import assert from "node:assert/strict";
import { test } from "node:test";
import type { GetCommandInput, QueryCommandInput } from "@aws-sdk/lib-dynamodb";
import { weeklyScheduleSchema } from "../../../src/subdomains/doctors/domain/value-objects/weekly-schedule.vo";
import { fromScheduleToDynamo } from "../../../src/subdomains/doctors/infrastructure/persistence/dynamodb/schedule.mappers";
import { createAppointment } from "../../../src/subdomains/appointments/domain/appointment.entity";
import { fromAppointmentToDynamo } from "../../../src/subdomains/appointments/infrastructure/persistence/dynamodb/appointment.mappers";
import { fromInviteeToDynamo } from "../../../src/subdomains/organizations/infrastructure/persistence/dynamodb/member-assignments";
import { UserRepository } from "../../../src/subdomains/users/infrastructure/persistence/dynamodb/user.repository";
import { DynamoDBOrganizationMembers } from "../../../src/subdomains/organizations/infrastructure/persistence/dynamodb/organization-members";
import { DynamoDBPendingAppointments } from "../../../src/subdomains/organizations/infrastructure/persistence/dynamodb/pending-appointments";
import { UserProfileRepository } from "../../../src/subdomains/users/infrastructure/persistence/dynamodb/user-profile.repository";
import { DynamoDBClinicSchedules } from "../../../src/subdomains/organizations/infrastructure/persistence/dynamodb/clinic-schedules";
import { DynamoDBAccountOwners } from "../../../src/subdomains/organizations/infrastructure/persistence/dynamodb/account-owners";
import { DynamoDBClinicOrganizations } from "../../../src/authorization/infrastructure/persistence/dynamodb/clinic-organizations";
import { SessionRepository } from "../../../src/authorization/infrastructure/persistence/dynamodb/session.repository";
import { createOwnerOrganization } from "../../../src/subdomains/organizations/domain/organization.entity";
import {
  fromClinicToDynamo,
  fromMembershipToDynamo,
} from "../../../src/subdomains/organizations/infrastructure/persistence/dynamodb/organization.mappers";
import { createAccount } from "../../../src/subdomains/users/domain/account.entity";
import { fromAccountToDynamo } from "../../../src/subdomains/users/infrastructure/persistence/dynamodb/account.mappers";
import { fromDomainToDynamo } from "../../../src/subdomains/users/infrastructure/persistence/dynamodb/user.mappers";
import {
  buildUser,
  COGNITO_SUB,
  capturingClient,
  sequenceClient,
} from "../../fakes";

// `organizations` escribe la sede y las memberships; `authorization` las lee
// con su propio esquema. Ninguno importa al otro: estas pruebas son las únicas
// que ven los dos lados y fallan si se separan.

const user = buildUser();
const { organization, clinic, memberships } = createOwnerOrganization({
  ownerUserId: user.id,
  accountId: user.accountId,
  name: "Consultorio Ana",
  address: "Av. Arequipa 123",
  specialty: "Pediatría",
});

test("la sesión lee, en la partición del usuario, las memberships que escribe organizations", async () => {
  const userItem = fromDomainToDynamo(user);
  const membershipItems = memberships.map(fromMembershipToDynamo);
  for (const item of membershipItems) assert.equal(item.PK, userItem.PK);
  const { client, inputs } = sequenceClient(
    { Items: [{ ItemType: userItem.ItemType, Id: userItem.Id }] },
    { Items: [userItem, ...membershipItems] },
  );

  const session = await new SessionRepository(
    client,
    "MainTable",
  ).findByCognitoSubWithMemberships(COGNITO_SUB);

  const [, partition] = inputs as QueryCommandInput[];
  assert.equal(
    partition?.ExpressionAttributeValues?.[":membership"],
    membershipItems[0]?.ItemType,
  );
  assert.deepEqual(session?.memberships, [
    {
      resourceId: organization.id,
      resourceType: "ORGANIZATION",
      accountId: user.accountId,
      role: "ADMIN",
    },
    {
      resourceId: clinic.id,
      resourceType: "CLINIC",
      accountId: user.accountId,
      role: "DOCTOR",
    },
  ]);
});

test("la policy lee la organización de la sede que escribe organizations, con la misma clave", async () => {
  const clinicItem = fromClinicToDynamo(clinic);
  const { client, inputs } = sequenceClient({ Item: clinicItem });

  const organizationId = await new DynamoDBClinicOrganizations(
    client,
    "MainTable",
  ).findOrganizationId(clinic.id);

  const [get] = inputs as GetCommandInput[];
  assert.deepEqual(get.Key, { PK: clinicItem.PK, SK: clinicItem.SK });
  assert.equal(organizationId, organization.id);
});

test("organizations lee el dueño de la cuenta que crea users, con la misma clave", async () => {
  const account = { ...createAccount(), ownerUserId: user.id };
  const accountItem = fromAccountToDynamo(account);
  const { client, inputs } = sequenceClient({ Item: accountItem });

  const owner = await new DynamoDBAccountOwners(
    client,
    "MainTable",
  ).findOwnerUserId(account.id);

  const [get] = inputs as GetCommandInput[];
  assert.deepEqual(get.Key, { PK: accountItem.PK, SK: accountItem.SK });
  assert.equal(owner, user.id);
});

test("organizations lee, en el índice de la sede, los horarios que escribe doctors", async () => {
  const scheduleItem = fromScheduleToDynamo({
    userId: user.id,
    clinicId: clinic.id,
    accountId: user.accountId,
    weeklySchedule: weeklyScheduleSchema.parse([
      { dayOfWeek: 1, startTime: "09:00", endTime: "13:00" },
    ]),
    updatedAt: new Date("2026-12-09T15:00:00.000Z"),
  });
  const { client, inputs } = sequenceClient({ Items: [scheduleItem] });

  const userIds = await new DynamoDBClinicSchedules(
    client,
    "MainTable",
  ).findScheduledUserIds(clinic.id);

  const [query] = inputs as QueryCommandInput[];
  assert.equal(query.IndexName, "GSI1");
  const values = query.ExpressionAttributeValues ?? {};
  assert.equal(scheduleItem.GSI1PK, values[":clinic"]);
  assert.ok(scheduleItem.GSI1SK.startsWith(String(values[":schedule"])));
  assert.deepEqual(userIds, [user.id]);
});

test("los usuarios de la organización leen, por su id y por su correo, la persona que escribe users al registrarse y en «Tus datos»", async () => {
  // El ítem del registro, con lo que «Tus datos» le suma.
  const profile = capturingClient();
  await new UserProfileRepository(profile.client, "MainTable").savePersonalData(
    user.id,
    {
      givenName: "Ana" as never,
      familyName: "Rojas" as never,
      phone: "+51987654321" as never,
      treatment: "DRA" as never,
    },
  );
  const [update] = profile.inputs as {
    UpdateExpression: string;
    ExpressionAttributeNames: Record<string, string>;
    ExpressionAttributeValues: Record<string, unknown>;
  }[];
  // Los pares `#Atributo = :valor` del SET, tal como los escribe users.
  const assignments = [
    ...(update?.UpdateExpression ?? "").matchAll(/(#\w+) = (:\w+)/g),
  ];
  const userItem = {
    ...fromDomainToDynamo(user),
    ...Object.fromEntries(
      assignments.map(([, name = "", value = ""]) => [
        update?.ExpressionAttributeNames[name],
        update?.ExpressionAttributeValues[value],
      ]),
    ),
  };
  const { client } = sequenceClient({ Item: userItem });

  const [person] = await new DynamoDBOrganizationMembers(
    client,
    "MainTable",
  ).findPeople([user.id]);

  const byEmail = await new DynamoDBOrganizationMembers(
    sequenceClient({ Items: [userItem] }).client,
    "MainTable",
  ).findPersonByEmail(user.email);
  assert.deepEqual(byEmail, person);
  assert.equal(userItem.GSI1PK, `USER_EMAIL#${user.email}`);
  assert.deepEqual(person, {
    id: user.id,
    accountId: user.accountId,
    email: user.email,
    name: "Ana",
    lastName: "Rojas",
    phone: "+51987654321",
    passwordPending: false,
  });
});

test("las citas pendientes de un médico se cuentan con la cita que escribe appointments, bajo su sede", async () => {
  const from = new Date("2026-12-20T15:00:00.000Z");
  const appointment = createAppointment(
    {
      accountId: user.accountId,
      organizationId: organization.id,
      clinicId: clinic.id,
      doctorUserId: user.id,
      patientId: "01M6MSQWFCK15Q3X04AQEQ0P01",
      specialty: "Pediatría",
      wall: { date: "2026-12-28", time: "09:00" },
    },
    from,
  );
  const item = fromAppointmentToDynamo(appointment);
  const { client, inputs } = sequenceClient({ Items: [item] });

  const pending = await new DynamoDBPendingAppointments(
    client,
    "MainTable",
  ).countPending(clinic.id, user.id, from);

  const [query] = inputs as QueryCommandInput[];
  assert.equal(query.ExpressionAttributeValues?.[":clinic"], item.GSI1PK);
  assert.ok(String(query.ExpressionAttributeValues?.[":from"]) <= item.GSI1SK);
  assert.ok(String(query.ExpressionAttributeValues?.[":to"]) > item.GSI1SK);
  assert.equal(query.ExpressionAttributeValues?.[":doctor"], item.DoctorUserId);
  assert.equal(pending, 1);
});

test("la sesión, el registro, el inicio de sesión, «Mi perfil» y los usuarios de la organización leen a la persona invitada que escribe organizations", async () => {
  const inviteeItem = fromInviteeToDynamo({
    id: user.id,
    accountId: user.accountId,
    email: "rosa@clinica.pe",
    name: "Rosa",
    lastName: "Quispe",
    phone: "+51911222333",
    cognitoSub: COGNITO_SUB,
    createdAt: new Date("2026-12-20T15:00:00.000Z"),
  });
  const membershipItem = fromMembershipToDynamo({
    userId: user.id,
    resourceId: clinic.id,
    resourceType: "CLINIC",
    accountId: user.accountId,
    role: "USER",
  });

  // La sesión: por el sub de Cognito, con su membership.
  const sessionClient = sequenceClient(
    { Items: [{ ItemType: inviteeItem.ItemType, Id: inviteeItem.Id }] },
    { Items: [inviteeItem, membershipItem] },
  );
  const session = await new SessionRepository(
    sessionClient.client,
    "MainTable",
  ).findByCognitoSubWithMemberships(COGNITO_SUB);
  assert.equal(session?.user.id, user.id);
  assert.equal(session?.user.confirmed, true);
  assert.equal(session?.user.onboardingCompleted, true);
  assert.deepEqual(session?.memberships, [
    {
      resourceId: clinic.id,
      resourceType: "CLINIC",
      accountId: user.accountId,
      role: "USER",
    },
  ]);

  // El registro: el correo ya está en uso.
  const signUpClient = sequenceClient({
    Items: [{ ItemType: inviteeItem.ItemType }],
  });
  assert.equal(
    await new UserRepository(signUpClient.client, "MainTable").existsByEmail(
      "rosa@clinica.pe" as never,
    ),
    true,
  );
  const [emailQuery] = signUpClient.inputs as QueryCommandInput[];
  assert.equal(
    emailQuery?.ExpressionAttributeValues?.[":gsi1pk"],
    inviteeItem.GSI1PK,
  );

  // El inicio de sesión: confirmado, por el sub de Cognito.
  const signInClient = sequenceClient({ Items: [inviteeItem] });
  assert.equal(
    await new UserRepository(signInClient.client, "MainTable").isConfirmed(
      COGNITO_SUB,
    ),
    true,
  );
  const [subQuery] = signInClient.inputs as QueryCommandInput[];
  assert.equal(
    subQuery?.ExpressionAttributeValues?.[":gsi2pk"],
    inviteeItem.GSI2PK,
  );

  // «Mi perfil»: sus datos personales, sin tratamiento.
  const personalData = await new UserProfileRepository(
    sequenceClient({ Item: inviteeItem }).client,
    "MainTable",
  ).findPersonalData(user.id);
  assert.equal(personalData.givenName, "Rosa");
  assert.equal(personalData.familyName, "Quispe");
  assert.equal(personalData.phone, "+51911222333");
  assert.equal(personalData.treatment ?? null, null);

  // Los usuarios de la organización: con la invitación pendiente.
  const [person] = await new DynamoDBOrganizationMembers(
    sequenceClient({ Item: inviteeItem }).client,
    "MainTable",
  ).findPeople([user.id]);
  assert.equal(person?.passwordPending, true);
  assert.equal(person?.name, "Rosa");
});
