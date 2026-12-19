import assert from "node:assert/strict";
import { test } from "node:test";
import { SPECIALTIES } from "../../../src/specialties";
import { AuthorizeRequestUseCase } from "../../../src/authorization/application/authorize-request.usecase";
import { CreateOrganizationUseCase } from "../../../src/subdomains/organizations/application/create-organization.usecase";
import { handleCreateOrganization } from "../../../src/subdomains/organizations/handlers/create-organization.http";
import {
  NOT_ACCOUNT_OWNER,
  ORGANIZATION_FAILED,
  ORGANIZATION_IN_FLIGHT,
  ORGANIZATION_NAME_TAKEN,
} from "../../../src/subdomains/organizations/handlers/http-messages";
import {
  buildUser,
  COGNITO_SUB,
  InMemoryAccountOwners,
  InMemoryClinicOrganizations,
  InMemoryOrganizations,
  InMemoryUsers,
  privateEvent,
  readDeclaredPolicy,
} from "../../fakes";

const declaredPolicy = readDeclaredPolicy("CreateOrganizationFunction");
const ANOTHER_USER_ID = "01M6MSQWFCK15Q3X04AQEQ0SFY";

const validBody = {
  name: "  Consultorio Ana ",
  address: "Av. Arequipa 123",
  specialty: "Pediatría",
};

const bodyEvent = (body: unknown) =>
  privateEvent({ body: JSON.stringify(body) });

const organizationFlow = ({ isOwner = true } = {}) => {
  const user = buildUser();
  const users = new InMemoryUsers([user]);
  users.incompleteOnboarding.add(user.id);
  const owners = new InMemoryAccountOwners();
  owners.owners.set(user.accountId, isOwner ? user.id : ANOTHER_USER_ID);
  const organizations = new InMemoryOrganizations();
  return {
    user,
    users,
    organizations,
    call: (event = bodyEvent(validBody)) =>
      handleCreateOrganization(event, {
        authorizeRequest: new AuthorizeRequestUseCase(
          users,
          new InMemoryClinicOrganizations(),
          declaredPolicy,
        ),
        createOrganization: new CreateOrganizationUseCase(
          owners,
          organizations,
          organizations,
        ),
      }),
  };
};

const body = (response: { body: string }) => JSON.parse(response.body);

test("POST /api/organizations crea la organización, la sede, la membership ADMIN sobre la organización y la DOCTOR sobre la sede con la especialidad", async () => {
  const { call, user, organizations } = organizationFlow();

  const response = await call();

  const [created] = organizations.created;
  assert.equal(response.statusCode, 201);
  assert.deepEqual(body(response), {
    organizationId: created?.organization.id,
    clinicId: created?.clinic.id,
  });
  assert.equal(created?.organization.name, "Consultorio Ana");
  assert.equal(created?.clinic.address, "Av. Arequipa 123");
  assert.deepEqual(
    created?.memberships.map(({ userId, resourceType, role, specialties }) => [
      userId,
      resourceType,
      role,
      specialties,
    ]),
    [
      [user.id, "ORGANIZATION", "ADMIN", undefined],
      [user.id, "CLINIC", "DOCTOR", ["Pediatría"]],
    ],
  );
});

test("repetir el pedido idéntico del onboarding sigue respondiendo lo mismo que la primera vez: crea una sola organización y responde las dos veces el mismo 201, con los mismos ids", async () => {
  const { call, organizations } = organizationFlow();

  const first = await call();
  const second = await call(
    bodyEvent({ ...validBody, name: "Consultorio Ana" }),
  );

  assert.equal(organizations.created.length, 1);
  assert.equal(second.statusCode, 201);
  assert.deepEqual(body(second), body(first));
});

test("de dos pedidos idénticos a la vez, sólo uno crea la organización", async () => {
  const { call, organizations } = organizationFlow();

  const responses = await Promise.all([call(), call()]);

  assert.equal(organizations.created.length, 1);
  assert.deepEqual(
    responses.map(({ statusCode }) => statusCode),
    [201, 201],
  );
  assert.deepEqual(body(responses[0]), body(responses[1]));
});

test("si el pedido idéntico todavía no termina, responde 409 sin crear nada", async () => {
  const { call, organizations } = organizationFlow();
  organizations.inFlight = true;

  const response = await call();

  assert.equal(response.statusCode, 409);
  assert.deepEqual(body(response), { message: ORGANIZATION_IN_FLIGHT });
  assert.equal(organizations.created.length, 0);
});

// La spec del onboarding por subdominio decía «con algún dato distinto»;
// desde workspace-selection, el nombre tampoco puede repetirse.
test("un pedido con otro nombre crea otra organización en la misma cuenta", async () => {
  const { call, organizations } = organizationFlow();

  const first = await call();
  const second = await call(
    bodyEvent({ ...validBody, name: "Consultorio Larco" }),
  );

  assert.equal(organizations.created.length, 2);
  assert.notDeepEqual(body(second), body(first));
});

test("el consultorio del onboarding con un nombre que ya existe en la cuenta responde 409", async () => {
  const { call, organizations } = organizationFlow();
  await call();

  const response = await call(
    bodyEvent({
      ...validBody,
      name: ` ${validBody.name.toUpperCase()} `,
      specialty: "Cardiología",
    }),
  );

  assert.equal(response.statusCode, 409);
  assert.deepEqual(body(response), { message: ORGANIZATION_NAME_TAKEN });
  assert.equal(organizations.created.length, 1);
});

test("sólo el dueño de la cuenta puede crear la organización; otro usuario recibe 403", async () => {
  const { call, organizations } = organizationFlow({ isOwner: false });

  const response = await call();

  assert.equal(response.statusCode, 403);
  assert.deepEqual(body(response), { message: NOT_ACCOUNT_OWNER });
  assert.equal(organizations.created.length, 0);
});

test("el 400 lleva el mensaje del primer campo inválido y no crea nada", async () => {
  const cases: [Record<string, unknown>, string][] = [
    [{ name: "   " }, "Escribe el nombre de tu consultorio."],
    [
      { name: "a".repeat(101) },
      "El nombre del consultorio no puede tener más de 100 caracteres.",
    ],
    [{ address: "" }, "Escribe la dirección de tu consultorio."],
    [
      { address: "a".repeat(201) },
      "La dirección no puede tener más de 200 caracteres.",
    ],
  ];
  for (const [override, message] of cases) {
    const { call, organizations } = organizationFlow();

    const response = await call(bodyEvent({ ...validBody, ...override }));

    assert.equal(response.statusCode, 400);
    assert.deepEqual(body(response), { message });
    assert.equal(organizations.created.length, 0);
  }
});

test("un cuerpo que no es un objeto JSON responde 400 con «La solicitud no es válida.»", async () => {
  for (const event of [
    privateEvent({ body: null }),
    privateEvent({ body: "no es json" }),
    privateEvent({ body: JSON.stringify(["Consultorio"]) }),
  ]) {
    const response = await organizationFlow().call(event);

    assert.equal(response.statusCode, 400);
    assert.deepEqual(body(response), { message: "La solicitud no es válida." });
  }
});

test("el ROUTE_POLICY de CreateOrganizationFunction no exige el onboarding terminado ni membership", () => {
  assert.deepEqual(declaredPolicy, { onboardingCompleted: false });
});

test("si falla DynamoDB al escribir o al leer la sesión, responde 500 con el mensaje de la ruta", async (context) => {
  context.mock.method(console, "error", () => {});
  const failingWrite = organizationFlow();
  failingWrite.organizations.failOnWrite = true;
  const failingRead = organizationFlow();
  failingRead.users.failOnRead = true;

  for (const flow of [failingWrite, failingRead]) {
    const response = await flow.call();

    assert.equal(response.statusCode, 500);
    assert.deepEqual(body(response), { message: ORGANIZATION_FAILED });
  }
});

test("ni los datos personales ni los tokens aparecen en los logs", async (context) => {
  const errors = context.mock.method(console, "error", () => {});
  const flow = organizationFlow();
  const secrets = [
    "Consultorio Ana",
    "Av. Arequipa 123",
    "ana@clinica.pe",
    COGNITO_SUB,
    "eyJhbGciOi.token.firma",
  ];
  flow.organizations.createOwnerOrganization = async () => {
    throw new Error(`falló con ${secrets.join(" ")}`);
  };

  const response = await flow.call();

  const logged = JSON.stringify(
    errors.mock.calls.map((call) => call.arguments),
  );
  assert.equal(response.statusCode, 500);
  for (const secret of secrets) {
    assert.equal(logged.includes(secret), false, secret);
    assert.equal(response.body.includes(secret), false, secret);
  }
});

const createdSpecialties = (
  organizations: ReturnType<typeof organizationFlow>["organizations"],
) =>
  organizations.created.flatMap(({ memberships }) =>
    memberships.flatMap(({ specialties }) => specialties ?? []),
  );

test("con una especialidad de la lista, crea el consultorio y la membership DOCTOR guarda ese nombre", async () => {
  const { call, organizations } = organizationFlow();

  const response = await call(
    bodyEvent({ ...validBody, specialty: "Ginecología y obstetricia" }),
  );

  assert.equal(response.statusCode, 201);
  assert.deepEqual(createdSpecialties(organizations), [
    "Ginecología y obstetricia",
  ]);
});

test("con espacios en los bordes, recorta la especialidad y la acepta", async () => {
  const { call, organizations } = organizationFlow();

  const response = await call(
    bodyEvent({ ...validBody, specialty: "  Pediatría  " }),
  );

  assert.equal(response.statusCode, 201);
  assert.deepEqual(createdSpecialties(organizations), ["Pediatría"]);
});

test("con un texto que no está en la lista responde 400 «Elige tu especialidad de la lista.» y no crea nada", async () => {
  for (const specialty of ["Pediatra", "pediatría", "PEDIATRÍA", "Otra"]) {
    const { call, organizations } = organizationFlow();

    const response = await call(bodyEvent({ ...validBody, specialty }));

    assert.equal(response.statusCode, 400, specialty);
    assert.deepEqual(body(response), {
      message: "Elige tu especialidad de la lista.",
    });
    assert.equal(organizations.created.length, 0);
  }
});

test("sin especialidad o vacía responde 400 «Elige tu especialidad.» y no crea nada", async () => {
  for (const specialty of [undefined, "", "   "]) {
    const { call, organizations } = organizationFlow();

    const response = await call(bodyEvent({ ...validBody, specialty }));

    assert.equal(response.statusCode, 400, String(specialty));
    assert.deepEqual(body(response), { message: "Elige tu especialidad." });
    assert.equal(organizations.created.length, 0);
  }
});

test("las 47 especialidades de la lista se aceptan", async () => {
  assert.equal(SPECIALTIES.length, 47);
  for (const specialty of SPECIALTIES) {
    const { call } = organizationFlow();

    const response = await call(bodyEvent({ ...validBody, specialty }));

    assert.equal(response.statusCode, 201, specialty);
  }
});

test("una especialidad que no es texto responde 400 «Elige tu especialidad.» y no crea nada", async () => {
  const { call, organizations } = organizationFlow();

  const response = await call(bodyEvent({ ...validBody, specialty: 7 }));

  assert.equal(response.statusCode, 400);
  assert.deepEqual(body(response), { message: "Elige tu especialidad." });
  assert.equal(organizations.created.length, 0);
});
