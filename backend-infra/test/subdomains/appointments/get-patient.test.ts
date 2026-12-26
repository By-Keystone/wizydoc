import assert from "node:assert/strict";
import { test } from "node:test";
import type { ULID } from "ulid";
import { GetPatientUseCase } from "../../../src/subdomains/appointments/application/get-patient.usecase";
import type { PatientScopeRequest } from "../../../src/subdomains/appointments/application/patient-scope";
import type { AppointmentStatus } from "../../../src/subdomains/appointments/domain/appointment.entity";
import type { AccountPlan } from "../../../src/subdomains/appointments/domain/monthly-cap";
import type {
  IPatientRecords,
  PatientAppointment,
  PatientRecord,
} from "../../../src/subdomains/appointments/domain/repository/patient-records.repository";
import { handleGetPatient } from "../../../src/subdomains/appointments/handlers/get-patient.http";

const ACCOUNT = "01M6MSQWFCK15Q3X04AQEQ0SA1";
const OTHER_ACCOUNT = "01M6MSQWFCK15Q3X04AQEQ0SA2";
const ORGANIZATION = "01M6MSQWFCK15Q3X04AQEQ0SB1";
const OTHER_ORGANIZATION = "01M6MSQWFCK15Q3X04AQEQ0SB2";
const MIRAFLORES = "01M6MSQWFCK15Q3X04AQEQ0SC1";
const SURCO = "01M6MSQWFCK15Q3X04AQEQ0SC2";
const OTHER_CLINIC = "01M6MSQWFCK15Q3X04AQEQ0SC3";
const ANA = "01M6MSQWFCK15Q3X04AQEQ0SD1";
const LUIS = "01M6MSQWFCK15Q3X04AQEQ0SD2";
const PATIENT = "01M6MSQWFCK15Q3X04AQEQ0P01";
const NOW = new Date("2026-12-20T15:00:00.000Z");

const record = (fields: Partial<PatientRecord> = {}): PatientRecord => ({
  id: PATIENT,
  accountId: ACCOUNT,
  name: "Lucía",
  lastName: "Torres",
  email: "lucia@example.com",
  phone: "+51987654321",
  documentType: "DNI",
  documentNumber: "12345678",
  birthDate: "1990-05-04",
  sex: "FEMALE",
  emergencyContact: null,
  insurer: "Rimac",
  bloodType: "O+",
  allergies: ["Penicilina"],
  background: null,
  medications: null,
  allergiesReviewedAt: new Date("2026-11-02T14:00:00.000Z"),
  updatedAt: new Date("2026-11-02T14:00:00.000Z"),
  updatedBy: null,
  ...fields,
});

const appointment = (
  n: number,
  clinicId: ULID,
  scheduledAt: string,
  fields: Partial<PatientAppointment> = {},
): PatientAppointment => ({
  id: `01M6MSQWFCK15Q3X04AQEQ0A0${n}`,
  clinicId,
  doctorUserId: ANA,
  specialty: "Pediatría",
  durationMinutes: 30,
  organizationId: ORGANIZATION,
  status: "PENDING" as AppointmentStatus,
  scheduledAt: new Date(scheduledAt),
  ...fields,
});

class FakeRecords implements IPatientRecords {
  constructor(
    readonly patient: PatientRecord | undefined,
    readonly appointments: PatientAppointment[],
  ) {}
  async *accountPatients() {}
  async findPatient(id: ULID) {
    return this.patient?.id === id ? this.patient : undefined;
  }
  async findAppointmentsOf(id: ULID) {
    return id === PATIENT ? this.appointments : [];
  }
  async updatePatient() {
    return false;
  }
}

const CLINICS: Record<string, { name: string; organizationId: ULID }> = {
  [MIRAFLORES]: { name: "Sede Miraflores", organizationId: ORGANIZATION },
  [SURCO]: { name: "Sede Surco", organizationId: ORGANIZATION },
  [OTHER_CLINIC]: { name: "Otra", organizationId: OTHER_ORGANIZATION },
};

const defaultAppointments = [
  appointment(1, MIRAFLORES, "2026-10-01T15:00:00.000Z", {
    status: "COMPLETED",
  }),
  appointment(2, SURCO, "2026-12-28T15:00:00.000Z", { doctorUserId: LUIS }),
  appointment(3, MIRAFLORES, "2026-11-10T15:00:00.000Z", {
    status: "NO_SHOW",
  }),
  // De otra organización de la misma cuenta: no entra ni al historial ni a
  // las métricas.
  appointment(4, OTHER_CLINIC, "2026-12-01T15:00:00.000Z", {
    organizationId: OTHER_ORGANIZATION,
    status: "COMPLETED",
  }),
];

const setup = ({
  plan = "CONSULTORIO" as AccountPlan | null,
  patient = record() as PatientRecord | undefined,
  appointments = defaultAppointments,
} = {}) => {
  const lookups: string[] = [];
  const useCase = new GetPatientUseCase(
    { findPlan: async () => plan ?? undefined },
    {
      directory: {
        findClinic: async (clinicId) =>
          CLINICS[clinicId]
            ? {
                id: clinicId,
                name: CLINICS[clinicId].name,
                address: "Av. Larco 123",
                accountId: ACCOUNT,
                organizationId: CLINICS[clinicId].organizationId,
                patientContact: null,
              }
            : undefined,
      },
      organizationClinics: {
        findClinicIds: async (accountId, organizationId) =>
          accountId === ACCOUNT && organizationId === ORGANIZATION
            ? [MIRAFLORES, SURCO]
            : [],
      },
    },
    {
      findClinic: async (clinicId) => {
        lookups.push(`clinic:${clinicId}`);
        const clinic = CLINICS[clinicId];
        return clinic
          ? {
              id: clinicId,
              name: clinic.name,
              address: "Av. Larco 123",
              accountId: ACCOUNT,
              organizationId: clinic.organizationId,
              patientContact: null,
            }
          : undefined;
      },
      findDoctorName: async (userId) => {
        lookups.push(`doctor:${userId}`);
        return userId === ANA
          ? { givenName: "Ana", familyName: "Rojas", treatment: "DRA" as const }
          : { givenName: "Luis", familyName: "Paz", treatment: null };
      },
    },
    new FakeRecords(patient, appointments),
    () => NOW,
  );
  return { useCase, lookups };
};

const clinic: PatientScopeRequest = { kind: "CLINIC", clinicId: MIRAFLORES };
const organization: PatientScopeRequest = {
  kind: "ORGANIZATION",
  organizationId: ORGANIZATION,
};

test("La ficha trae los datos del paciente, su historial en las sedes de la organización y sus métricas", async () => {
  const { useCase, lookups } = setup();

  for (const scope of [clinic, organization]) {
    const result = await useCase.execute({
      accountId: ACCOUNT,
      scope,
      patientId: PATIENT,
    });
    assert.equal(result.kind, "found");
    if (result.kind !== "found") return;
    const { patient, history, metrics } = result.detail;
    assert.equal("accountId" in patient, false);
    assert.equal(patient.bloodType, "O+");
    assert.deepEqual(patient.allergies, ["Penicilina"]);
    assert.equal(patient.allergiesReviewedAt, "2026-11-02T14:00:00.000Z");
    assert.equal(patient.updatedAt, "2026-11-02T14:00:00.000Z");
    // Las de Surco también, desde la sede Miraflores: la ficha es del
    // consultorio. La de otra organización, no.
    assert.deepEqual(history, [
      {
        id: "01M6MSQWFCK15Q3X04AQEQ0A02",
        scheduledAt: "2026-12-28T15:00:00.000Z",
        status: "PENDING",
        specialty: "Pediatría",
        durationMinutes: 30,
        clinicName: "Sede Surco",
        doctorName: "Luis Paz",
      },
      {
        id: "01M6MSQWFCK15Q3X04AQEQ0A03",
        scheduledAt: "2026-11-10T15:00:00.000Z",
        status: "NO_SHOW",
        specialty: "Pediatría",
        durationMinutes: 30,
        clinicName: "Sede Miraflores",
        doctorName: "Dra. Ana Rojas",
      },
      {
        id: "01M6MSQWFCK15Q3X04AQEQ0A01",
        scheduledAt: "2026-10-01T15:00:00.000Z",
        status: "COMPLETED",
        specialty: "Pediatría",
        durationMinutes: 30,
        clinicName: "Sede Miraflores",
        doctorName: "Dra. Ana Rojas",
      },
    ]);
    assert.deepEqual(metrics, {
      totalAppointments: 3,
      completedCount: 1,
      noShowCount: 1,
      firstVisitAt: "2026-10-01T15:00:00.000Z",
      lastVisitAt: "2026-10-01T15:00:00.000Z",
      nextAppointmentAt: "2026-12-28T15:00:00.000Z",
    });
  }
  // Cada sede y cada médico, una sola lectura por pedido.
  assert.equal(
    lookups.filter((lookup) => lookup === `clinic:${MIRAFLORES}`).length,
    2,
  );
  assert.equal(
    lookups.filter((lookup) => lookup === `doctor:${ANA}`).length,
    2,
  );
});

test("Un paciente sin citas en la sede u organización responde 404", async () => {
  // Sólo atendido en Surco: no es de Miraflores, sí de la organización.
  const onlySurco = [appointment(1, SURCO, "2026-10-01T15:00:00.000Z")];
  assert.equal(
    (
      await setup({ appointments: onlySurco }).useCase.execute({
        accountId: ACCOUNT,
        scope: clinic,
        patientId: PATIENT,
      })
    ).kind,
    "not-found",
  );
  assert.equal(
    (
      await setup({ appointments: onlySurco }).useCase.execute({
        accountId: ACCOUNT,
        scope: organization,
        patientId: PATIENT,
      })
    ).kind,
    "found",
  );
  // Sólo en otra organización de la cuenta.
  assert.equal(
    (
      await setup({ appointments: [defaultAppointments[3]] }).useCase.execute({
        accountId: ACCOUNT,
        scope: organization,
        patientId: PATIENT,
      })
    ).kind,
    "not-found",
  );
});

test("la ficha de otra cuenta, o que no existe, responde 404 aunque tenga citas en la sede", async () => {
  // Otra cuenta, o una ficha que no está (aquí, la de otro id).
  for (const patient of [
    record({ accountId: OTHER_ACCOUNT }),
    record({ id: "01M6MSQWFCK15Q3X04AQEQ0P09" }),
  ]) {
    const result = await setup({ patient }).useCase.execute({
      accountId: ACCOUNT,
      scope: clinic,
      patientId: PATIENT,
    });
    assert.equal(result.kind, "not-found");
  }
  // La membership de otra cuenta tampoco ve la sede.
  const result = await setup().useCase.execute({
    accountId: OTHER_ACCOUNT,
    scope: clinic,
    patientId: PATIENT,
  });
  assert.equal(result.kind, "not-found");
});

test("En Gratis, la ficha responde 402", async () => {
  for (const plan of ["FREE", null] as const) {
    const result = await setup({ plan }).useCase.execute({
      accountId: ACCOUNT,
      scope: clinic,
      patientId: PATIENT,
    });
    assert.equal(result.kind, "not-in-plan", String(plan));
  }
  // También con un id que no es un ULID: el plan va antes.
  const invalid = await setup({ plan: "FREE" }).useCase.execute({
    accountId: ACCOUNT,
    scope: clinic,
    patientId: "no-es-un-ulid",
  });
  assert.equal(invalid.kind, "not-in-plan");
  const response = await handleGetPatient(eventFor(), {
    authorizeRequest: authorized,
    getPatient: setup({ plan: "FREE" }).useCase,
    resourceType: "CLINIC",
  });
  assert.equal(response.statusCode, 402);
  assert.deepEqual(JSON.parse(response.body), {
    message: "Tu plan no incluye la ficha del paciente.",
  });
});

test("la ruta responde la ficha en data, sin caché, y 404 a un id que no es un ULID o no es del alcance", async () => {
  const deps = {
    authorizeRequest: authorized,
    getPatient: setup().useCase,
    resourceType: "CLINIC" as const,
  };
  const found = await handleGetPatient(
    eventFor({ patientId: PATIENT.toLowerCase() }),
    deps,
  );
  assert.equal(found.statusCode, 200);
  assert.equal(found.headers?.["cache-control"], "no-store");
  assert.equal(JSON.parse(found.body).data.patient.id, PATIENT);

  for (const patientId of ["no-es-un-ulid", "01M6MSQWFCK15Q3X04AQEQ0P09"]) {
    const response = await handleGetPatient(eventFor({ patientId }), deps);
    assert.equal(response.statusCode, 404, patientId);
    assert.deepEqual(JSON.parse(response.body), {
      message: "No encontramos lo que buscas.",
    });
  }

  // En la organización, el recurso del camino es la organización.
  const inOrganization = await handleGetPatient(
    eventFor({ resourceId: ORGANIZATION }),
    { ...deps, resourceType: "ORGANIZATION" },
  );
  assert.equal(inOrganization.statusCode, 200);
});

const authorized = {
  execute: async () => ({
    kind: "authorized" as const,
    user: { id: "01M6MSQWFCK15Q3X04AQEQ0SU1" },
    membership: {
      resourceId: MIRAFLORES,
      resourceType: "CLINIC" as const,
      accountId: ACCOUNT,
      role: "USER" as const,
    },
  }),
} as never;

function eventFor(fields: { patientId?: string; resourceId?: string } = {}) {
  return {
    body: null,
    headers: {},
    pathParameters: {
      resourceId: fields.resourceId ?? MIRAFLORES,
      patientId: fields.patientId ?? PATIENT,
    },
    requestContext: { authorizer: { claims: { sub: "cognito-sub" } } },
  };
}
