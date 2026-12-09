import assert from "node:assert/strict";
import { test } from "node:test";
import { AuthorizeRequestUseCase } from "../../../src/authorization/application/authorize-request.usecase";
import type { Membership } from "../../../src/authorization/domain/membership.entity";
import { GetOrganizationSummaryUseCase } from "../../../src/subdomains/organizations/application/get-organization-summary.usecase";
import { handleGetOrganizationSummary } from "../../../src/subdomains/organizations/handlers/get-organization-summary.http";
import { ORGANIZATION_SUMMARY_FAILED } from "../../../src/subdomains/organizations/handlers/http-messages";
import {
  buildUser,
  InMemoryClinicOrganizations,
  InMemoryClinicSchedules,
  InMemoryOrganizationDirectory,
  InMemoryUsers,
  privateEvent,
  readDeclaredPolicy,
} from "../../fakes";

const declaredPolicy = readDeclaredPolicy("GetOrganizationSummaryFunction");
const LARCO_ORG = "01M6MSQWFCK15Q3X04AQEQ0SB0";
const LARCO_SEDE = "01M6MSQWFCK15Q3X04AQEQ0SC1";
const MIRAFLORES_SEDE = "01M6MSQWFCK15Q3X04AQEQ0SC2";
const ARENALES_ORG = "01M6MSQWFCK15Q3X04AQEQ0SB3";
const ARENALES_SEDE = "01M6MSQWFCK15Q3X04AQEQ0SC4";
const ANA = "01M6MSQWFCK15Q3X04AQEQ0SD5";
const BRUNO = "01M6MSQWFCK15Q3X04AQEQ0SD6";

const user = buildUser();

const sede = (id: string) => ({ id, name: id, address: `${id} 123` });

const adminOf = (resourceId: string): Membership => ({
  resourceId,
  resourceType: "ORGANIZATION",
  accountId: user.accountId,
  role: "ADMIN",
});

/**
 * La organización de Larco con dos sedes y la de Arenales con una. `doctors`
 * y `scheduled` dicen, por sede, quién tiene membership `DOCTOR` y quién
 * tiene horario.
 */
const summaryFlow = ({
  memberships = [adminOf(LARCO_ORG)],
  larcoClinics = [sede(LARCO_SEDE), sede(MIRAFLORES_SEDE)],
  doctors = {},
  scheduled = {},
}: {
  memberships?: Membership[];
  larcoClinics?: ReturnType<typeof sede>[];
  doctors?: Record<string, string[]>;
  scheduled?: Record<string, string[]>;
} = {}) => {
  const users = new InMemoryUsers([user]);
  users.memberships.set(user.id, memberships);
  const directory = new InMemoryOrganizationDirectory();
  directory.organizations.set(LARCO_ORG, {
    id: LARCO_ORG,
    name: "Clínica Larco",
    clinics: larcoClinics,
  });
  directory.organizations.set(ARENALES_ORG, {
    id: ARENALES_ORG,
    name: "Arenales",
    clinics: [sede(ARENALES_SEDE)],
  });
  for (const [clinicId, userIds] of Object.entries(doctors)) {
    directory.directDoctors.set(clinicId, userIds);
  }
  const schedules = new InMemoryClinicSchedules();
  for (const [clinicId, userIds] of Object.entries(scheduled)) {
    schedules.scheduled.set(clinicId, userIds);
  }
  return {
    directory,
    call: (resourceId = LARCO_ORG) =>
      handleGetOrganizationSummary(privateEvent({ resourceId }), {
        authorizeRequest: new AuthorizeRequestUseCase(
          users,
          new InMemoryClinicOrganizations(),
          declaredPolicy,
        ),
        getOrganizationSummary: new GetOrganizationSummaryUseCase(
          directory,
          schedules,
        ),
      }),
  };
};

const body = (response: { body: string }) => JSON.parse(response.body);
const summaryOf = async (flow: Parameters<typeof summaryFlow>[0]) => {
  const response = await summaryFlow(flow).call();
  assert.equal(response.statusCode, 200);
  return body(response);
};

test("el administrador de una organización con dos sedes recibe dos sedes", async () => {
  const summary = await summaryOf({});

  assert.equal(summary.clinicCount, 2);
});

test("una organización sin sedes responde cero sedes y cero médicos", async () => {
  const summary = await summaryOf({ larcoClinics: [] });

  assert.deepEqual(summary, { clinicCount: 0, doctorCount: 0 });
});

test("un médico con horario en una sede de la organización cuenta como un médico", async () => {
  const summary = await summaryOf({
    doctors: { [LARCO_SEDE]: [ANA] },
    scheduled: { [LARCO_SEDE]: [ANA] },
  });

  assert.equal(summary.doctorCount, 1);
});

test("un médico con horario en dos sedes de la organización cuenta una vez", async () => {
  const summary = await summaryOf({
    doctors: { [LARCO_SEDE]: [ANA], [MIRAFLORES_SEDE]: [ANA, BRUNO] },
    scheduled: { [LARCO_SEDE]: [ANA], [MIRAFLORES_SEDE]: [ANA, BRUNO] },
  });

  assert.equal(summary.doctorCount, 2);
});

test("quien atiende en una sede sin haber guardado horario no cuenta", async () => {
  const summary = await summaryOf({
    doctors: { [LARCO_SEDE]: [ANA, BRUNO] },
    scheduled: { [LARCO_SEDE]: [ANA] },
  });

  assert.equal(summary.doctorCount, 1);
});

test("un administrador de la organización sin membership DOCTOR en sus sedes no cuenta", async () => {
  // Bruno es administrador de la organización: en la sede sólo hereda el rol,
  // así que no tiene membership directa `DOCTOR` ni puede guardar horario.
  // Que el rol heredado no aparezca entre los médicos de la sede lo prueba
  // `findDirectDoctorIds` en dynamodb.test.ts.
  const summary = await summaryOf({
    memberships: [adminOf(LARCO_ORG)],
    doctors: { [LARCO_SEDE]: [ANA] },
    scheduled: { [LARCO_SEDE]: [ANA] },
  });

  assert.equal(summary.doctorCount, 1);
});

test("un horario en una sede de otra organización no cuenta", async () => {
  const summary = await summaryOf({
    doctors: { [LARCO_SEDE]: [ANA], [ARENALES_SEDE]: [BRUNO] },
    scheduled: { [LARCO_SEDE]: [ANA], [ARENALES_SEDE]: [BRUNO] },
  });

  assert.deepEqual(summary, { clinicCount: 2, doctorCount: 1 });
});

test("un miembro de la organización que no es ADMIN recibe 403", async () => {
  const response = await summaryFlow({
    memberships: [{ ...adminOf(LARCO_ORG), role: "USER" }],
  }).call();

  assert.equal(response.statusCode, 403);
});

test("quien no es miembro de la organización recibe 404", async () => {
  const response = await summaryFlow({
    memberships: [adminOf(ARENALES_ORG)],
  }).call(LARCO_ORG);

  assert.equal(response.statusCode, 404);
});

test("si falla la lectura, responde 500 con su mensaje", async (context) => {
  context.mock.method(console, "error", () => {});
  const flow = summaryFlow();
  flow.directory.failOnRead = true;

  const response = await flow.call();

  assert.equal(response.statusCode, 500);
  assert.deepEqual(body(response), { message: ORGANIZATION_SUMMARY_FAILED });
});

test("el ROUTE_POLICY de GetOrganizationSummaryFunction exige ser ADMIN de la organización", () => {
  assert.deepEqual(declaredPolicy, {
    member: true,
    resourceType: "ORGANIZATION",
    roles: ["ADMIN"],
  });
});
