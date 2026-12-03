import assert from "node:assert/strict";
import { test } from "node:test";
import { AuthorizeRequestUseCase } from "../../../src/authorization/application/authorize-request.usecase";
import type { Membership } from "../../../src/authorization/domain/membership.entity";
import { ListMembershipsUseCase } from "../../../src/subdomains/organizations/application/list-memberships.usecase";
import { MEMBERSHIPS_FAILED } from "../../../src/subdomains/organizations/handlers/http-messages";
import { handleListMemberships } from "../../../src/subdomains/organizations/handlers/list-memberships.http";
import {
  buildUser,
  InMemoryClinicOrganizations,
  InMemoryOrganizationDirectory,
  InMemoryUsers,
  privateEvent,
  readDeclaredPolicy,
} from "../../fakes";

const declaredPolicy = readDeclaredPolicy("ListMembershipsFunction");
const LARCO_ORG = "01M6MSQWFCK15Q3X04AQEQ0SB0";
const LARCO_SEDE = "01M6MSQWFCK15Q3X04AQEQ0SC1";
const MIRAFLORES_SEDE = "01M6MSQWFCK15Q3X04AQEQ0SC2";
const ARENALES_ORG = "01M6MSQWFCK15Q3X04AQEQ0SB3";
const ARENALES_SEDE = "01M6MSQWFCK15Q3X04AQEQ0SC4";

const sede = (id: string, name: string) => ({
  id,
  name,
  address: `${name} 123`,
});

const listFlow = (memberships: Membership[]) => {
  const user = buildUser();
  const users = new InMemoryUsers([user]);
  users.memberships.set(user.id, memberships);
  const directory = new InMemoryOrganizationDirectory();
  directory.organizations.set(LARCO_ORG, {
    id: LARCO_ORG,
    name: "Clínica Larco",
    clinics: [
      sede(MIRAFLORES_SEDE, "Sede Miraflores"),
      sede(LARCO_SEDE, "sede Larco"),
    ],
  });
  directory.organizations.set(ARENALES_ORG, {
    id: ARENALES_ORG,
    name: "Arenales",
    clinics: [sede(ARENALES_SEDE, "Sede Arenales")],
  });
  return {
    users,
    directory,
    call: () =>
      handleListMemberships(privateEvent(), {
        authorizeRequest: new AuthorizeRequestUseCase(
          users,
          new InMemoryClinicOrganizations(),
          declaredPolicy,
        ),
        listMemberships: new ListMembershipsUseCase(directory),
      }),
  };
};

const membership = (overrides: Partial<Membership>): Membership => ({
  resourceId: LARCO_ORG,
  resourceType: "ORGANIZATION",
  accountId: buildUser().accountId,
  role: "ADMIN",
  ...overrides,
});

const body = (response: { body: string }) => JSON.parse(response.body);
const organizationsOf = async (memberships: Membership[]) =>
  body(await listFlow(memberships).call()).organizations;

test("un miembro de una organización ve la organización con su rol y todas sus sedes con ese rol heredado", async () => {
  const [organization] = await organizationsOf([membership({ role: "USER" })]);

  assert.equal(organization.role, "USER");
  assert.deepEqual(
    organization.clinics.map(
      ({ id, role, accessVia, attends }: Record<string, unknown>) => ({
        id,
        role,
        accessVia,
        attends,
      }),
    ),
    [
      {
        id: LARCO_SEDE,
        role: "USER",
        accessVia: "INHERITED_FROM_ORG",
        attends: false,
      },
      {
        id: MIRAFLORES_SEDE,
        role: "USER",
        accessVia: "INHERITED_FROM_ORG",
        attends: false,
      },
    ],
  );
});

test("en una sede donde tiene un rol directo más alto que el de su organización, ve el rol directo", async () => {
  const [organization] = await organizationsOf([
    membership({ role: "USER" }),
    membership({
      resourceId: LARCO_SEDE,
      resourceType: "CLINIC",
      role: "DOCTOR",
    }),
  ]);

  const larco = organization.clinics.find(
    ({ id }: { id: string }) => id === LARCO_SEDE,
  );
  assert.deepEqual(
    { role: larco.role, accessVia: larco.accessVia, attends: larco.attends },
    { role: "DOCTOR", accessVia: "DIRECT", attends: true },
  );
});

test("el dueño que terminó el onboarding ve su sede con rol ADMIN heredado y attends en verdadero", async () => {
  const [organization] = await organizationsOf([
    membership({ role: "ADMIN" }),
    membership({
      resourceId: LARCO_SEDE,
      resourceType: "CLINIC",
      role: "DOCTOR",
    }),
  ]);

  const larco = organization.clinics.find(
    ({ id }: { id: string }) => id === LARCO_SEDE,
  );
  assert.deepEqual(
    { role: larco.role, accessVia: larco.accessVia, attends: larco.attends },
    { role: "ADMIN", accessVia: "INHERITED_FROM_ORG", attends: true },
  );
});

test("un miembro sólo de una sede ve esa sede, con su rol directo, y la organización con rol nulo, sin las otras sedes", async () => {
  const organizations = await organizationsOf([
    membership({
      resourceId: MIRAFLORES_SEDE,
      resourceType: "CLINIC",
      role: "DOCTOR",
    }),
  ]);

  assert.deepEqual(organizations, [
    {
      id: LARCO_ORG,
      name: "Clínica Larco",
      role: null,
      clinics: [
        {
          ...sede(MIRAFLORES_SEDE, "Sede Miraflores"),
          role: "DOCTOR",
          accessVia: "DIRECT",
          attends: true,
        },
      ],
    },
  ]);
});

test("una sede recién creada que el índice todavía no devuelve sale una sola vez, dentro de su organización y con el rol heredado", async () => {
  const flow = listFlow([
    membership({ role: "ADMIN" }),
    membership({
      resourceId: LARCO_SEDE,
      resourceType: "CLINIC",
      role: "DOCTOR",
    }),
  ]);
  flow.directory.notYetIndexedClinics.add(LARCO_SEDE);

  const { organizations } = body(await flow.call());

  assert.equal(organizations.length, 1);
  const larco = organizations[0].clinics.find(
    ({ id }: { id: string }) => id === LARCO_SEDE,
  );
  assert.deepEqual(
    { role: larco.role, accessVia: larco.accessVia, attends: larco.attends },
    { role: "ADMIN", accessVia: "INHERITED_FROM_ORG", attends: true },
  );
});

test("las memberships de otra cuenta no aparecen", async () => {
  const organizations = await organizationsOf([
    membership({ accountId: "01M6MSQWFCK15Q3X04AQEQ0S9Z" }),
    membership({
      resourceId: MIRAFLORES_SEDE,
      resourceType: "CLINIC",
      role: "DOCTOR",
      accountId: "01M6MSQWFCK15Q3X04AQEQ0S9Z",
    }),
  ]);

  assert.deepEqual(organizations, []);
});

test("la lista sale ordenada por nombre, organizaciones y sedes", async () => {
  const organizations = await organizationsOf([
    membership({}),
    membership({ resourceId: ARENALES_ORG }),
  ]);

  assert.deepEqual(
    organizations.map(({ name, clinics }: Record<string, unknown>) => [
      name,
      (clinics as { name: string }[]).map(({ name }) => name),
    ]),
    [
      ["Arenales", ["Sede Arenales"]],
      ["Clínica Larco", ["sede Larco", "Sede Miraflores"]],
    ],
  );
});

test("sin memberships, la lista está vacía", async () => {
  const response = await listFlow([]).call();

  assert.equal(response.statusCode, 200);
  assert.equal(response.headers?.["cache-control"], "no-store");
  assert.deepEqual(body(response), { organizations: [] });
});

test("si falla la lectura, responde 500 con su mensaje", async (context) => {
  context.mock.method(console, "error", () => {});
  const failingDirectory = listFlow([membership({})]);
  failingDirectory.directory.failOnRead = true;
  const failingSession = listFlow([membership({})]);
  failingSession.users.failOnRead = true;

  for (const flow of [failingDirectory, failingSession]) {
    const response = await flow.call();

    assert.equal(response.statusCode, 500);
    assert.deepEqual(body(response), { message: MEMBERSHIPS_FAILED });
  }
});

test("el ROUTE_POLICY de ListMembershipsFunction exige el onboarding terminado, sin membership de un recurso", () => {
  assert.deepEqual(declaredPolicy, {});
});
