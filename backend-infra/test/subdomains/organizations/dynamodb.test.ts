import assert from "node:assert/strict";
import { test } from "node:test";
import {
  ConditionalCheckFailedException,
  TransactionCanceledException,
  TransactionConflictException,
} from "@aws-sdk/client-dynamodb";
import type {
  GetCommandInput,
  QueryCommandInput,
  TransactWriteCommandInput,
  UpdateCommandInput,
} from "@aws-sdk/lib-dynamodb";
import {
  createAccountOrganization,
  createOwnerOrganization,
} from "../../../src/subdomains/organizations/domain/organization.entity";
import {
  fromClinicToDynamo,
  fromMembershipToDynamo,
  fromOrganizationToDynamo,
} from "../../../src/subdomains/organizations/infrastructure/persistence/dynamodb/organization.mappers";
import { DoctorSpecialtiesRepository } from "../../../src/subdomains/organizations/infrastructure/persistence/dynamodb/doctor-specialties.repository";
import { DynamoDBClinicSchedules } from "../../../src/subdomains/organizations/infrastructure/persistence/dynamodb/clinic-schedules";
import { OrganizationDirectory } from "../../../src/subdomains/organizations/infrastructure/persistence/dynamodb/organization-directory";
import { DynamoDBOrganizationMembers } from "../../../src/subdomains/organizations/infrastructure/persistence/dynamodb/organization-members";
import { OrganizationRepository } from "../../../src/subdomains/organizations/infrastructure/persistence/dynamodb/organization.repository";
import { capturingClient, sequenceClient } from "../../fakes";

const OWNER_ID = "01M6MSQWFCK15Q3X04AQEQ0SFY";
const ACCOUNT_ID = "01M6MSQWFCK15Q3X04AQEQ0S8Q";
const NOW = new Date("2026-11-30T15:00:00.000Z");
const ownerOrganization = createOwnerOrganization(
  {
    ownerUserId: OWNER_ID,
    accountId: ACCOUNT_ID,
    name: "Consultorio Ana",
    address: "Av. Arequipa 123",
    specialty: "Pediatría",
  },
  NOW,
);
const { organization, clinic } = ownerOrganization;

const canceled = (codes: string[]) =>
  new TransactionCanceledException({
    message: "x",
    $metadata: {},
    CancellationReasons: codes.map((Code) => ({ Code })),
  });

test("la organización, la sede, las dos memberships del dueño, el nombre y el registro del pedido se escriben en una sola transacción, sin pisar nada", async () => {
  const { client, inputs } = sequenceClient({});

  const outcome = await new OrganizationRepository(
    client,
    "MainTable",
  ).createOwnerOrganization(ownerOrganization, { key: "abc", now: NOW });

  const [{ TransactItems = [] }] = inputs as TransactWriteCommandInput[];
  const items = TransactItems.map(({ Put }) => Put?.Item);
  assert.equal(outcome, "created");
  assert.deepEqual(
    items.map((item) => [item?.PK, item?.SK, item?.ItemType]),
    [
      [`ORG#${organization.id}`, "!", "ORGANIZATION"],
      [`CLINIC#${clinic.id}`, "!", "CLINIC"],
      [`USER#${OWNER_ID}`, `MEMBERSHIP#${organization.id}`, "MEMBERSHIP"],
      [`USER#${OWNER_ID}`, `MEMBERSHIP#${clinic.id}`, "MEMBERSHIP"],
      [`ORG_NAME#${ACCOUNT_ID}#consultorio ana`, "!", "ORGANIZATION_NAME"],
      ["IDEMPOTENCY#abc", "!", "IDEMPOTENCY"],
    ],
  );
  for (const { Put } of TransactItems.slice(0, 5)) {
    assert.equal(Put?.ConditionExpression, "attribute_not_exists(PK)");
  }
  assert.deepEqual(items[5]?.Response, {
    organizationId: organization.id,
    clinicId: clinic.id,
  });
});

test("los ítems de la organización y la sede quedan indexados por cuenta y por organización, y las memberships por recurso", async () => {
  const { client, inputs } = sequenceClient({});

  await new OrganizationRepository(client, "MainTable").createOwnerOrganization(
    ownerOrganization,
    { key: "abc", now: NOW },
  );

  const [{ TransactItems = [] }] = inputs as TransactWriteCommandInput[];
  const [orgItem, clinicItem, adminItem, doctorItem] = TransactItems.map(
    ({ Put }) => Put?.Item ?? {},
  );
  assert.deepEqual(
    [orgItem.GSI1PK, orgItem.GSI1SK],
    [`ACCOUNT#${ACCOUNT_ID}`, `ORG#${organization.id}`],
  );
  assert.deepEqual(
    [clinicItem.GSI1PK, clinicItem.GSI2PK, clinicItem.Address],
    [`ORG#${organization.id}`, `ACCOUNT#${ACCOUNT_ID}`, "Av. Arequipa 123"],
  );
  assert.deepEqual(
    [adminItem.Role, adminItem.GSI1PK, adminItem.GSI1SK, adminItem.Specialties],
    ["ADMIN", `ORG#${organization.id}`, `MEMBER#${OWNER_ID}`, undefined],
  );
  assert.deepEqual(
    [doctorItem.Role, doctorItem.GSI1PK, doctorItem.Specialties],
    ["DOCTOR", `CLINIC#${clinic.id}`, ["Pediatría"]],
  );
});

test("si el registro del pedido ya existe, la transacción no escribe nada y el pedido es repetido", async () => {
  const { client } = capturingClient({
    // Un pedido idéntico ya atendido choca también con su propio nombre: gana
    // la idempotencia.
    failure: canceled([
      "None",
      "None",
      "None",
      "None",
      "ConditionalCheckFailed",
      "ConditionalCheckFailed",
    ]),
  });

  const outcome = await new OrganizationRepository(
    client,
    "MainTable",
  ).createOwnerOrganization(ownerOrganization, { key: "abc", now: NOW });

  assert.equal(outcome, "repeated");
});

test("si choca con un pedido idéntico en curso, el pedido queda en curso", async () => {
  for (const failure of [
    canceled(["None", "None", "None", "None", "None", "TransactionConflict"]),
    new TransactionConflictException({ message: "x", $metadata: {} }),
  ]) {
    const { client } = capturingClient({ failure });

    const outcome = await new OrganizationRepository(
      client,
      "MainTable",
    ).createOwnerOrganization(ownerOrganization, { key: "abc", now: NOW });

    assert.equal(outcome, "in-flight");
  }
});

test("si la cuenta ya tiene una organización con ese nombre, la transacción no escribe nada y el nombre está tomado", async () => {
  const { client } = capturingClient({
    failure: canceled([
      "None",
      "None",
      "None",
      "None",
      "ConditionalCheckFailed",
      "None",
    ]),
  });

  const outcome = await new OrganizationRepository(
    client,
    "MainTable",
  ).createOwnerOrganization(ownerOrganization, { key: "abc", now: NOW });

  assert.equal(outcome, "name-taken");
});

test("la organización vacía, la membership ADMIN de quien la crea y su nombre se escriben en una sola transacción, sin pisar nada", async () => {
  const { client, inputs } = sequenceClient({});
  const accountOrganization = createAccountOrganization(
    { creatorUserId: OWNER_ID, accountId: ACCOUNT_ID, name: "Clínica  Larco" },
    NOW,
  );

  const outcome = await new OrganizationRepository(
    client,
    "MainTable",
  ).createAccountOrganization(accountOrganization);

  const [{ TransactItems = [] }] = inputs as TransactWriteCommandInput[];
  const items = TransactItems.map(({ Put }) => Put?.Item);
  const id = accountOrganization.organization.id;
  assert.equal(outcome, "created");
  assert.deepEqual(
    items.map((item) => [item?.PK, item?.SK, item?.ItemType]),
    [
      [`ORG#${id}`, "!", "ORGANIZATION"],
      [`USER#${OWNER_ID}`, `MEMBERSHIP#${id}`, "MEMBERSHIP"],
      [`ORG_NAME#${ACCOUNT_ID}#clinica larco`, "!", "ORGANIZATION_NAME"],
    ],
  );
  assert.equal(items[1]?.Role, "ADMIN");
  assert.equal(items[2]?.Name, "Clínica  Larco");
  for (const { Put } of TransactItems) {
    assert.equal(Put?.ConditionExpression, "attribute_not_exists(PK)");
  }
});

test("crear una organización vacía con un nombre tomado, o que otro pedido está tomando, no escribe nada; otro error se propaga", async () => {
  const accountOrganization = createAccountOrganization(
    { creatorUserId: OWNER_ID, accountId: ACCOUNT_ID, name: "Clínica Larco" },
    NOW,
  );
  const taken = capturingClient({
    failure: canceled(["None", "None", "ConditionalCheckFailed"]),
  });
  // Un doble clic: el otro pedido está escribiendo el mismo nombre.
  const racing = capturingClient({
    failure: canceled(["None", "None", "TransactionConflict"]),
  });
  const failing = capturingClient({ failure: new Error("Throttling") });

  assert.equal(
    await new OrganizationRepository(
      taken.client,
      "MainTable",
    ).createAccountOrganization(accountOrganization),
    "name-taken",
  );
  assert.equal(
    await new OrganizationRepository(
      racing.client,
      "MainTable",
    ).createAccountOrganization(accountOrganization),
    "name-taken",
  );
  await assert.rejects(
    new OrganizationRepository(
      failing.client,
      "MainTable",
    ).createAccountOrganization(accountOrganization),
    /Throttling/,
  );
});

test("si la cuenta tiene organizaciones se pregunta al índice GSI1 por cuenta, con una sola", async () => {
  const { client, inputs } = sequenceClient({ Items: [{}] }, { Items: [] });
  const directory = new OrganizationDirectory(client, "MainTable");

  assert.equal(await directory.hasOrganizations(ACCOUNT_ID), true);
  assert.equal(await directory.hasOrganizations(ACCOUNT_ID), false);
  const [query] = inputs as QueryCommandInput[];
  assert.equal(query.IndexName, "GSI1");
  assert.equal(query.Limit, 1);
  assert.deepEqual(query.ExpressionAttributeValues, {
    ":account": `ACCOUNT#${ACCOUNT_ID}`,
    ":organization": "ORG#",
  });
});

test("las sedes sueltas y los nombres de sus organizaciones se leen por su clave, y lo que no existe se omite", async () => {
  const { client, inputs } = sequenceClient(
    { Item: fromClinicToDynamo(clinic) },
    { Item: undefined },
    { Item: fromOrganizationToDynamo(organization) },
  );
  const directory = new OrganizationDirectory(client, "MainTable");

  const clinics = await directory.findClinics([
    clinic.id,
    "01M6MSQWFCK15Q3X04AQEQ0SZZ",
  ]);
  const names = await directory.findOrganizationNames([organization.id]);

  assert.deepEqual(clinics, [
    {
      id: clinic.id,
      name: clinic.name,
      address: clinic.address,
      organizationId: organization.id,
    },
  ]);
  assert.deepEqual(names, [{ id: organization.id, name: organization.name }]);
  assert.deepEqual(
    (inputs as GetCommandInput[]).map(({ Key }) => Key),
    [
      { PK: `CLINIC#${clinic.id}`, SK: "!" },
      { PK: "CLINIC#01M6MSQWFCK15Q3X04AQEQ0SZZ", SK: "!" },
      { PK: `ORG#${organization.id}`, SK: "!" },
    ],
  );
});

test("cualquier otro error de DynamoDB se propaga", async () => {
  const { client } = capturingClient({ failure: new Error("Throttling") });

  await assert.rejects(
    new OrganizationRepository(client, "MainTable").createOwnerOrganization(
      ownerOrganization,
      { key: "abc", now: NOW },
    ),
    /Throttling/,
  );
});

test("las organizaciones se leen con lectura consistente, y sus sedes del índice GSI1 por organización, sin sus miembros", async () => {
  const { client, inputs } = sequenceClient(
    { Item: { ItemType: "ORGANIZATION", Name: "Consultorio Ana" } },
    {
      Items: [
        {
          ItemType: "CLINIC",
          Id: clinic.id,
          Name: "Consultorio Ana",
          Address: "Av. Arequipa 123",
        },
        { ItemType: "OTRO", Id: "x", Name: "x", Address: "x" },
      ],
    },
  );

  const organizations = await new OrganizationDirectory(
    client,
    "MainTable",
  ).findWithClinics([organization.id]);

  const [get, query] = inputs as [GetCommandInput, QueryCommandInput];
  assert.deepEqual(get.Key, { PK: `ORG#${organization.id}`, SK: "!" });
  assert.equal(get.ConsistentRead, true);
  assert.equal(query.IndexName, "GSI1");
  assert.deepEqual(query.ExpressionAttributeValues, {
    ":organization": `ORG#${organization.id}`,
    ":clinic": "CLINIC#",
  });
  assert.deepEqual(organizations, [
    {
      id: organization.id,
      name: "Consultorio Ana",
      clinics: [
        { id: clinic.id, name: "Consultorio Ana", address: "Av. Arequipa 123" },
      ],
    },
  ]);
});

test("una organización que no existe se omite de la lista", async () => {
  const { client } = sequenceClient({}, { Items: [] });

  const organizations = await new OrganizationDirectory(
    client,
    "MainTable",
  ).findWithClinics([organization.id]);

  assert.deepEqual(organizations, []);
});

test("la lista lee las organizaciones y las sedes con las claves con que se escriben", async () => {
  const organizationItem = fromOrganizationToDynamo(organization);
  const clinicItem = fromClinicToDynamo(clinic);
  const { client, inputs } = sequenceClient(
    { Item: organizationItem },
    { Items: [clinicItem] },
  );

  const [found] = await new OrganizationDirectory(
    client,
    "MainTable",
  ).findWithClinics([organization.id]);

  const [get, query] = inputs as [GetCommandInput, QueryCommandInput];
  assert.deepEqual(get.Key, {
    PK: organizationItem.PK,
    SK: organizationItem.SK,
  });
  assert.equal(
    query.ExpressionAttributeValues?.[":organization"],
    clinicItem.GSI1PK,
  );
  assert.ok(
    clinicItem.GSI1SK.startsWith(
      String(query.ExpressionAttributeValues?.[":clinic"]),
    ),
  );
  assert.deepEqual(found?.clinics, [
    { id: clinic.id, name: clinic.name, address: clinic.address },
  ]);
});

test("las sedes de una organización salen del índice GSI1 por organización, sólo las de tipo sede y de todas las páginas", async () => {
  const OTHER_CLINIC = "01M6MSQWFCK15Q3X04AQEQ0SC9";
  const { client, inputs } = sequenceClient(
    {
      Items: [{ ItemType: "CLINIC", Id: clinic.id }],
      LastEvaluatedKey: { GSI1PK: `ORG#${organization.id}` },
    },
    {
      Items: [
        { ItemType: "OTHER", Id: "x" },
        { ItemType: "CLINIC", Id: OTHER_CLINIC },
      ],
    },
  );

  const clinicIds = await new OrganizationDirectory(
    client,
    "MainTable",
  ).findClinicIds(organization.id);

  assert.deepEqual(clinicIds, [clinic.id, OTHER_CLINIC]);
  const [first, second] = inputs as QueryCommandInput[];
  assert.equal(first.IndexName, "GSI1");
  assert.deepEqual(first.ExpressionAttributeValues, {
    ":organization": `ORG#${organization.id}`,
    ":clinic": "CLINIC#",
  });
  assert.deepEqual(second.ExclusiveStartKey, {
    GSI1PK: `ORG#${organization.id}`,
  });
});

test("quienes atienden en una sede son sus memberships directas DOCTOR, del índice GSI1 por sede y de todas las páginas", async () => {
  const doctorItem = fromMembershipToDynamo(
    ownerOrganization.memberships.find(({ role }) => role === "DOCTOR") ??
      assert.fail("el onboarding crea la membership DOCTOR"),
  );
  assert.equal(doctorItem.GSI1PK, `CLINIC#${clinic.id}`);
  const { client, inputs } = sequenceClient(
    {
      Items: [doctorItem],
      LastEvaluatedKey: { GSI1PK: `CLINIC#${clinic.id}` },
    },
    {
      Items: [
        { ...doctorItem, UserId: "01M6MSQWFCK15Q3X04AQEQ0SU1", Role: "USER" },
        { ...doctorItem, UserId: "01M6MSQWFCK15Q3X04AQEQ0SU5", Role: "ADMIN" },
        {
          ...doctorItem,
          UserId: "01M6MSQWFCK15Q3X04AQEQ0SU2",
          ItemType: "OTHER",
        },
      ],
    },
  );

  const doctorIds = await new OrganizationDirectory(
    client,
    "MainTable",
  ).findDirectDoctorIds(clinic.id);

  assert.deepEqual(doctorIds, [OWNER_ID]);
  const [first, second] = inputs as QueryCommandInput[];
  assert.equal(first.IndexName, "GSI1");
  assert.deepEqual(first.ExpressionAttributeValues, {
    ":clinic": `CLINIC#${clinic.id}`,
    ":member": "MEMBER#",
  });
  // El rol que se hereda de la organización vive bajo `ORG#<id>`: la consulta
  // por la sede nunca lo trae.
  const organizationMembership = fromMembershipToDynamo(
    ownerOrganization.memberships.find(({ role }) => role === "ADMIN") ??
      assert.fail("el onboarding crea la membership ADMIN"),
  );
  assert.notEqual(
    organizationMembership.GSI1PK,
    first.ExpressionAttributeValues?.[":clinic"],
  );
  assert.ok(second.ExclusiveStartKey);
});

test("quienes tienen horario en una sede salen del índice GSI1 por sede, sólo los horarios y de todas las páginas", async () => {
  const ANA = "01M6MSQWFCK15Q3X04AQEQ0SU3";
  const BRUNO = "01M6MSQWFCK15Q3X04AQEQ0SU4";
  const { client, inputs } = sequenceClient(
    {
      Items: [{ ItemType: "SCHEDULE", UserId: ANA }],
      LastEvaluatedKey: { GSI1PK: `CLINIC#${clinic.id}` },
    },
    {
      Items: [
        { ItemType: "OTHER", UserId: "x" },
        { ItemType: "SCHEDULE", UserId: BRUNO },
      ],
    },
  );

  const userIds = await new DynamoDBClinicSchedules(
    client,
    "MainTable",
  ).findScheduledUserIds(clinic.id);

  assert.deepEqual(userIds, [ANA, BRUNO]);
  const [first, second] = inputs as QueryCommandInput[];
  assert.equal(first.IndexName, "GSI1");
  assert.deepEqual(first.ExpressionAttributeValues, {
    ":clinic": `CLINIC#${clinic.id}`,
    ":schedule": "SCHEDULE#",
  });
  assert.ok(second.ExclusiveStartKey);
});

test("las especialidades del médico se leen de su membership DOCTOR de la sede, [] si no tiene; sin esa membership, no hay", async () => {
  const doctor = sequenceClient(
    {
      Item: {
        ItemType: "MEMBERSHIP",
        Role: "DOCTOR",
        Specialties: ["Pediatría"],
      },
    },
    // El administrador que queda como médico de una sede nueva: sin el
    // atributo, porque el mapper lo omite.
    { Item: { ItemType: "MEMBERSHIP", Role: "DOCTOR" } },
    { Item: { ItemType: "MEMBERSHIP", Role: "ADMIN" } },
    {},
  );
  const repository = new DoctorSpecialtiesRepository(
    doctor.client,
    "MainTable",
  );

  assert.deepEqual(await repository.find(OWNER_ID, clinic.id), ["Pediatría"]);
  assert.deepEqual(await repository.find(OWNER_ID, clinic.id), []);
  assert.equal(await repository.find(OWNER_ID, clinic.id), undefined);
  assert.equal(await repository.find(OWNER_ID, clinic.id), undefined);
  const [get] = doctor.inputs as GetCommandInput[];
  assert.deepEqual(get.Key, {
    PK: `USER#${OWNER_ID}`,
    SK: `MEMBERSHIP#${clinic.id}`,
  });
});

test("reemplazar las especialidades actualiza sólo la membership DOCTOR que ya existe", async () => {
  const { client, inputs } = capturingClient();

  const replaced = await new DoctorSpecialtiesRepository(
    client,
    "MainTable",
  ).replace(OWNER_ID, clinic.id, ["Dermatología", "Medicina general"]);

  const [update] = inputs as UpdateCommandInput[];
  assert.equal(replaced, true);
  assert.deepEqual(update.Key, {
    PK: `USER#${OWNER_ID}`,
    SK: `MEMBERSHIP#${clinic.id}`,
  });
  assert.equal(update.UpdateExpression, "SET #Specialties = :specialties");
  assert.equal(
    update.ConditionExpression,
    "#ItemType = :itemType AND #Role = :doctor",
  );
  assert.deepEqual(update.ExpressionAttributeValues, {
    ":specialties": ["Dermatología", "Medicina general"],
    ":itemType": "MEMBERSHIP",
    ":doctor": "DOCTOR",
  });

  const missing = await new DoctorSpecialtiesRepository(
    capturingClient({
      failure: new ConditionalCheckFailedException({
        message: "The conditional request failed",
        $metadata: {},
      }),
    }).client,
    "MainTable",
  ).replace(OWNER_ID, clinic.id, ["Pediatría"]);
  assert.equal(missing, false);
});

test("los miembros de un recurso salen de su índice, sólo las membership, y las especialidades sólo de un médico", async () => {
  const { client, inputs } = sequenceClient({
    Items: [
      {
        ItemType: "MEMBERSHIP",
        UserId: "01M6MSQWFCK15Q3X04AQEQ0U01",
        ResourceId: "01M6MSQWFCK15Q3X04AQEQ0SC1",
        ResourceType: "CLINIC",
        Role: "DOCTOR",
        Specialties: ["Pediatría"],
      },
      {
        ItemType: "MEMBERSHIP",
        UserId: "01M6MSQWFCK15Q3X04AQEQ0U02",
        ResourceId: "01M6MSQWFCK15Q3X04AQEQ0SC1",
        ResourceType: "CLINIC",
        Role: "USER",
        Specialties: ["Pediatría"],
      },
      { ItemType: "SCHEDULE" },
    ],
  });

  const members = await new DynamoDBOrganizationMembers(
    client,
    "MainTable",
  ).membersOf({ type: "CLINIC", id: "01M6MSQWFCK15Q3X04AQEQ0SC1" });

  const [query] = inputs as QueryCommandInput[];
  assert.equal(query.IndexName, "GSI1");
  assert.deepEqual(query.ExpressionAttributeValues, {
    ":resource": "CLINIC#01M6MSQWFCK15Q3X04AQEQ0SC1",
    ":member": "MEMBER#",
  });
  assert.deepEqual(
    members.map(({ role, specialties }) => ({ role, specialties })),
    [
      { role: "DOCTOR", specialties: ["Pediatría"] },
      { role: "USER", specialties: [] },
    ],
  );
});

test("una persona se busca por su correo en el índice de correos, y sin ítem de usuario no hay nadie", async () => {
  const { client, inputs } = sequenceClient({ Items: [] });

  const found = await new DynamoDBOrganizationMembers(
    client,
    "MainTable",
  ).findPersonByEmail("ana@clinica.pe");

  const [query] = inputs as QueryCommandInput[];
  assert.equal(query.IndexName, "GSI1");
  assert.deepEqual(query.ExpressionAttributeValues, {
    ":email": "USER_EMAIL#ana@clinica.pe",
  });
  assert.equal(found, undefined);
});
