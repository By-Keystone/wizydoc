import assert from "node:assert/strict";
import { test } from "node:test";
import { AuthorizeRequestUseCase } from "../../../src/authorization/application/authorize-request.usecase";
import type { Membership } from "../../../src/authorization/domain/membership.entity";
import { ListOrganizationsUseCase } from "../../../src/subdomains/organizations/application/list-organizations.usecase";
import { ORGANIZATIONS_FAILED } from "../../../src/subdomains/organizations/handlers/http-messages";
import { handleListOrganizations } from "../../../src/subdomains/organizations/handlers/list-organizations.http";
import {
  buildUser,
  InMemoryClinicOrganizations,
  InMemoryOrganizationDirectory,
  InMemoryUsers,
  privateEvent,
  readDeclaredPolicy,
} from "../../fakes";

const declaredPolicy = readDeclaredPolicy("ListOrganizationsFunction");
const ORGANIZATION_ID = "01M6MSQWFCK15Q3X04AQEQ0SB0";
const CLINIC_ID = "01M6MSQWFCK15Q3X04AQEQ0SC1";
const consultorioAna = {
  id: ORGANIZATION_ID,
  name: "Consultorio Ana",
  clinics: [
    { id: CLINIC_ID, name: "Consultorio Ana", address: "Av. Arequipa 123" },
  ],
};

const listFlow = (memberships: Membership[] = []) => {
  const user = buildUser();
  const users = new InMemoryUsers([user]);
  users.incompleteOnboarding.add(user.id);
  users.memberships.set(user.id, memberships);
  const directory = new InMemoryOrganizationDirectory();
  directory.organizations.set(ORGANIZATION_ID, consultorioAna);
  return {
    user,
    users,
    directory,
    call: () =>
      handleListOrganizations(privateEvent(), {
        authorizeRequest: new AuthorizeRequestUseCase(
          users,
          new InMemoryClinicOrganizations(),
          declaredPolicy,
        ),
        listOrganizations: new ListOrganizationsUseCase(directory),
      }),
  };
};

const membership = (overrides: Partial<Membership>): Membership => ({
  resourceId: ORGANIZATION_ID,
  resourceType: "ORGANIZATION",
  accountId: buildUser().accountId,
  role: "ADMIN",
  ...overrides,
});

const body = (response: { body: string }) => JSON.parse(response.body);

test("GET /api/organizations responde las organizaciones de las que el usuario es miembro, con sus sedes", async () => {
  const response = await listFlow([
    membership({}),
    membership({
      resourceId: CLINIC_ID,
      resourceType: "CLINIC",
      role: "DOCTOR",
    }),
  ]).call();

  assert.equal(response.statusCode, 200);
  assert.equal(response.headers?.["cache-control"], "no-store");
  assert.deepEqual(body(response), { organizations: [consultorioAna] });
});

test("GET /api/organizations responde una lista vacía si el usuario no es miembro de ninguna organización", async () => {
  const { call, directory } = listFlow([]);

  const response = await call();

  assert.equal(response.statusCode, 200);
  assert.deepEqual(body(response), { organizations: [] });
  assert.deepEqual(directory.requested, []);
});

test("las organizaciones salen de las memberships de organización que leyó la policy, sin repetir", async () => {
  const { call, directory } = listFlow([
    membership({}),
    membership({ role: "DOCTOR" }),
    membership({ resourceId: CLINIC_ID, resourceType: "CLINIC" }),
  ]);

  await call();

  assert.deepEqual(directory.requested, [[ORGANIZATION_ID]]);
});

test("el ROUTE_POLICY de ListOrganizationsFunction no exige el onboarding terminado ni membership", () => {
  assert.deepEqual(declaredPolicy, { onboardingCompleted: false });
});

test("si falla DynamoDB al leer las organizaciones o la sesión, responde 500 con el mensaje de la ruta", async (context) => {
  context.mock.method(console, "error", () => {});
  const failingDirectory = listFlow([membership({})]);
  failingDirectory.directory.failOnRead = true;
  const failingSession = listFlow([membership({})]);
  failingSession.users.failOnRead = true;

  for (const flow of [failingDirectory, failingSession]) {
    const response = await flow.call();

    assert.equal(response.statusCode, 500);
    assert.deepEqual(body(response), { message: ORGANIZATIONS_FAILED });
  }
});
