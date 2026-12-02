import assert from "node:assert/strict";
import { test } from "node:test";
import { AuthorizeRequestUseCase } from "../../../src/authorization/application/authorize-request.usecase";
import type { Membership } from "../../../src/authorization/domain/membership.entity";
import { CreateAccountOrganizationUseCase } from "../../../src/subdomains/organizations/application/create-account-organization.usecase";
import { handleCreateAccountOrganization } from "../../../src/subdomains/organizations/handlers/create-account-organization.http";
import {
  ACCOUNT_ORGANIZATION_FAILED,
  NOT_ORGANIZATION_ADMIN,
  ORGANIZATION_NAME_TAKEN,
} from "../../../src/subdomains/organizations/handlers/http-messages";
import {
  buildUser,
  InMemoryAccountOwners,
  InMemoryClinicOrganizations,
  InMemoryOrganizationDirectory,
  InMemoryOrganizations,
  InMemoryUsers,
  privateEvent,
  readDeclaredPolicy,
} from "../../fakes";

const declaredPolicy = readDeclaredPolicy("CreateAccountOrganizationFunction");
const ANOTHER_USER_ID = "01M6MSQWFCK15Q3X04AQEQ0SFY";
const ORGANIZATION_ID = "01M6MSQWFCK15Q3X04AQEQ0SB0";
const OTHER_ACCOUNT_ID = "01M6MSQWFCK15Q3X04AQEQ0S9Z";

const bodyEvent = (body: unknown) =>
  privateEvent({ body: JSON.stringify(body) });

interface FlowOptions {
  memberships?: Membership[];
  isOwner?: boolean;
  accountHasOrganizations?: boolean;
  organizations?: InMemoryOrganizations;
}

const createFlow = ({
  memberships = [],
  isOwner = false,
  accountHasOrganizations = true,
  organizations = new InMemoryOrganizations(),
}: FlowOptions = {}) => {
  const user = buildUser();
  const users = new InMemoryUsers([user]);
  users.memberships.set(user.id, memberships);
  const owners = new InMemoryAccountOwners();
  owners.owners.set(user.accountId, isOwner ? user.id : ANOTHER_USER_ID);
  const directory = new InMemoryOrganizationDirectory();
  if (accountHasOrganizations) {
    directory.accountsWithOrganizations.add(user.accountId);
  }
  return {
    user,
    users,
    organizations,
    call: (event = bodyEvent({ name: "Clínica Larco" })) =>
      handleCreateAccountOrganization(event, {
        authorizeRequest: new AuthorizeRequestUseCase(
          users,
          new InMemoryClinicOrganizations(),
          declaredPolicy,
        ),
        createAccountOrganization: new CreateAccountOrganizationUseCase(
          owners,
          directory,
          organizations,
        ),
      }),
  };
};

const adminOf = (accountId: string): Membership => ({
  resourceId: ORGANIZATION_ID,
  resourceType: "ORGANIZATION",
  accountId,
  role: "ADMIN",
});

const body = (response: { body: string }) => JSON.parse(response.body);

test("un ADMIN de una organización crea otra, queda como su ADMIN y responde 201 con su id", async () => {
  const { call, user, organizations } = createFlow({
    memberships: [adminOf(buildUser().accountId)],
  });

  const response = await call(bodyEvent({ name: "  Clínica Larco " }));

  const [created] = organizations.createdEmpty;
  assert.equal(response.statusCode, 201);
  assert.deepEqual(body(response), {
    organizationId: created?.organization.id,
  });
  assert.equal(created?.organization.name, "Clínica Larco");
  assert.equal(created?.organization.accountId, user.accountId);
  assert.deepEqual(created?.membership, {
    userId: user.id,
    resourceId: created?.organization.id,
    resourceType: "ORGANIZATION",
    accountId: user.accountId,
    role: "ADMIN",
  });
});

test("el dueño de una cuenta sin organizaciones crea una", async () => {
  const { call, organizations } = createFlow({
    isOwner: true,
    accountHasOrganizations: false,
  });

  const response = await call();

  assert.equal(response.statusCode, 201);
  assert.equal(organizations.createdEmpty.length, 1);
});

test("quien no es ADMIN de ninguna organización, ni dueño sin organizaciones, recibe 403 y no se crea nada", async () => {
  for (const options of [
    // Médico de la organización, no administrador.
    { memberships: [{ ...adminOf(buildUser().accountId), role: "DOCTOR" }] },
    // ADMIN, pero de una organización de otra cuenta.
    { memberships: [adminOf(OTHER_ACCOUNT_ID)] },
    // Dueño, pero la cuenta ya tiene organizaciones.
    { isOwner: true, accountHasOrganizations: true },
    // Ni dueño ni miembro, en una cuenta sin organizaciones.
    { accountHasOrganizations: false },
  ] as FlowOptions[]) {
    const { call, organizations } = createFlow(options);

    const response = await call();

    assert.equal(response.statusCode, 403);
    assert.deepEqual(body(response), { message: NOT_ORGANIZATION_ADMIN });
    assert.equal(organizations.createdEmpty.length, 0);
  }
});

test("un nombre vacío o de más de 100 caracteres responde 400", async () => {
  for (const [name, message] of [
    ["   ", "Escribe el nombre de la organización."],
    [undefined, "Escribe el nombre de la organización."],
    [
      "a".repeat(101),
      "El nombre de la organización no puede tener más de 100 caracteres.",
    ],
  ] as const) {
    const { call, organizations } = createFlow({
      memberships: [adminOf(buildUser().accountId)],
    });

    const response = await call(bodyEvent({ name }));

    assert.equal(response.statusCode, 400);
    assert.deepEqual(body(response), { message });
    assert.equal(organizations.createdEmpty.length, 0);
  }
});

test("un nombre que ya existe en la cuenta, aunque cambien mayúsculas, tildes o espacios, responde 409 y no se crea nada", async () => {
  const flow = createFlow({ memberships: [adminOf(buildUser().accountId)] });
  await flow.call(bodyEvent({ name: "Clínica Larco" }));

  for (const name of ["clinica larco", "CLÍNICA   LARCO", " Clinica Larco "]) {
    const response = await flow.call(bodyEvent({ name }));

    assert.equal(response.statusCode, 409, name);
    assert.deepEqual(body(response), { message: ORGANIZATION_NAME_TAKEN });
  }
  assert.equal(flow.organizations.createdEmpty.length, 1);
});

test("la ñ no cuenta como tilde: «Peña» y «Pena» son nombres distintos", async () => {
  const flow = createFlow({ memberships: [adminOf(buildUser().accountId)] });

  const first = await flow.call(bodyEvent({ name: "Consultorio Peña" }));
  const second = await flow.call(bodyEvent({ name: "Consultorio Pena" }));

  assert.equal(first.statusCode, 201);
  assert.equal(second.statusCode, 201);
});

test("el mismo nombre en otra cuenta sí se puede usar", async () => {
  const organizations = new InMemoryOrganizations();
  const ownAccount = createFlow({
    memberships: [adminOf(buildUser().accountId)],
    organizations,
  });
  await ownAccount.call();
  const otherAccountUser = buildUser({ accountId: OTHER_ACCOUNT_ID });
  const users = new InMemoryUsers([otherAccountUser]);
  users.memberships.set(otherAccountUser.id, [adminOf(OTHER_ACCOUNT_ID)]);

  const response = await handleCreateAccountOrganization(
    bodyEvent({ name: "Clínica Larco" }),
    {
      authorizeRequest: new AuthorizeRequestUseCase(
        users,
        new InMemoryClinicOrganizations(),
        declaredPolicy,
      ),
      createAccountOrganization: new CreateAccountOrganizationUseCase(
        new InMemoryAccountOwners(),
        new InMemoryOrganizationDirectory(),
        organizations,
      ),
    },
  );

  assert.equal(response.statusCode, 201);
  assert.equal(organizations.createdEmpty.length, 2);
});

test("si falla DynamoDB, responde 500 con el mensaje de la ruta", async (context) => {
  context.mock.method(console, "error", () => {});
  const failing = createFlow({ memberships: [adminOf(buildUser().accountId)] });
  failing.organizations.failOnWrite = true;

  const response = await failing.call();

  assert.equal(response.statusCode, 500);
  assert.deepEqual(body(response), { message: ACCOUNT_ORGANIZATION_FAILED });
});

test("el ROUTE_POLICY de CreateAccountOrganizationFunction exige el onboarding terminado, sin membership de un recurso", () => {
  assert.deepEqual(declaredPolicy, {});
});
