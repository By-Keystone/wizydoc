import assert from "node:assert/strict";
import { test } from "node:test";
import type { ULID } from "ulid";
import type { MembershipRole } from "../../../src/authorization/domain/membership.entity";
import type { PatientScopeRequest } from "../../../src/subdomains/appointments/application/patient-scope";
import { UpdatePatientUseCase } from "../../../src/subdomains/appointments/application/update-patient.usecase";
import type { AccountPlan } from "../../../src/subdomains/appointments/domain/monthly-cap";
import type {
  IPatientRecords,
  PatientAppointment,
  PatientRecord,
  PatientRecordChange,
} from "../../../src/subdomains/appointments/domain/repository/patient-records.repository";
import { handleUpdatePatient } from "../../../src/subdomains/appointments/handlers/update-patient.http";

const ACCOUNT = "01M6MSQWFCK15Q3X04AQEQ0SA1";
const OTHER_ACCOUNT = "01M6MSQWFCK15Q3X04AQEQ0SA2";
const ORGANIZATION = "01M6MSQWFCK15Q3X04AQEQ0SB1";
const MIRAFLORES = "01M6MSQWFCK15Q3X04AQEQ0SC1";
const SURCO = "01M6MSQWFCK15Q3X04AQEQ0SC2";
const PATIENT = "01M6MSQWFCK15Q3X04AQEQ0P01";
const EDITOR = "01M6MSQWFCK15Q3X04AQEQ0SU1";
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
  sex: null,
  emergencyContact: null,
  insurer: null,
  bloodType: null,
  allergies: [],
  background: null,
  medications: null,
  allergiesReviewedAt: null,
  updatedAt: new Date("2026-11-02T14:00:00.000Z"),
  updatedBy: null,
  ...fields,
});

const appointmentIn = (clinicId: ULID): PatientAppointment => ({
  id: "01M6MSQWFCK15Q3X04AQEQ0A01",
  clinicId,
  doctorUserId: "01M6MSQWFCK15Q3X04AQEQ0SD1",
  specialty: "Pediatría",
  durationMinutes: 30,
  organizationId: ORGANIZATION,
  status: "PENDING",
  scheduledAt: new Date("2026-12-28T15:00:00.000Z"),
});

interface Update {
  patientId: ULID;
  accountId: ULID;
  change: PatientRecordChange;
  edit: { by: ULID; at: Date };
}

class FakeRecords implements IPatientRecords {
  readonly updates: Update[] = [];
  constructor(
    readonly patient: PatientRecord,
    readonly appointments: PatientAppointment[],
    // Si la ficha cambió de cuenta o se borró entre la lectura y la escritura.
    readonly writable = true,
  ) {}
  async *accountPatients() {}
  async findPatient(id: ULID) {
    return this.patient.id === id ? this.patient : undefined;
  }
  async findAppointmentsOf(id: ULID) {
    return id === PATIENT ? this.appointments : [];
  }
  async updatePatient(
    patientId: ULID,
    accountId: ULID,
    change: PatientRecordChange,
    edit: { by: ULID; at: Date },
  ) {
    if (!this.writable) return false;
    this.updates.push({ patientId, accountId, change, edit });
    return true;
  }
}

const setup = ({
  plan = "CONSULTORIO" as AccountPlan | null,
  patient = record(),
  appointments = [appointmentIn(MIRAFLORES)],
  writable = true,
} = {}) => {
  const records = new FakeRecords(patient, appointments, writable);
  const useCase = new UpdatePatientUseCase(
    { findPlan: async () => plan ?? undefined },
    {
      directory: {
        findClinic: async (clinicId) =>
          [MIRAFLORES, SURCO].includes(clinicId)
            ? {
                id: clinicId,
                name: "Sede",
                address: "Av. Larco 123",
                accountId: ACCOUNT,
                organizationId: ORGANIZATION,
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
    records,
    () => NOW,
  );
  return { useCase, records };
};

const clinic: PatientScopeRequest = { kind: "CLINIC", clinicId: MIRAFLORES };

const edit = (
  useCase: UpdatePatientUseCase,
  body: unknown,
  fields: { role?: MembershipRole; patientId?: string; accountId?: ULID } = {},
) =>
  useCase.execute({
    accountId: fields.accountId ?? ACCOUNT,
    role: fields.role ?? "ADMIN",
    userId: EDITOR,
    scope: clinic,
    patientId: fields.patientId ?? PATIENT,
    body,
  });

const HEALTH_BODY = {
  bloodType: "O+",
  allergies: ["Penicilina"],
  background: "Asma",
  medications: "Salbutamol",
};

test("Un administrador o médico edita los datos básicos y los de salud; otro rol sólo los básicos, y con datos de salud recibe 403 sin cambiar nada", async () => {
  for (const role of ["ADMIN", "DOCTOR"] as const) {
    const { useCase, records } = setup();
    const result = await edit(
      useCase,
      { name: "  Lucía María ", phone: "+51 911 222 333", ...HEALTH_BODY },
      { role },
    );
    assert.equal(result.kind, "updated", role);
    assert.deepEqual(records.updates, [
      {
        patientId: PATIENT,
        accountId: ACCOUNT,
        change: {
          name: "Lucía María",
          phone: "+51 911 222 333",
          ...HEALTH_BODY,
          allergiesReview: "stamp",
        },
        edit: { by: EDITOR, at: NOW },
      },
    ]);
  }

  // Otro rol, sólo los básicos.
  const { useCase, records } = setup();
  assert.equal(
    (
      await edit(
        useCase,
        { insurer: "Rimac", birthDate: null },
        { role: "USER" },
      )
    ).kind,
    "updated",
  );
  assert.deepEqual(records.updates[0]?.change, {
    insurer: "Rimac",
    birthDate: null,
    allergiesReview: undefined,
  });

  for (const health of [
    { bloodType: null },
    { allergies: [] },
    { background: "x" },
    { medications: "x" },
    { allergiesReviewed: false },
  ]) {
    const denied = setup();
    const result = await edit(
      denied.useCase,
      { name: "Lucía", ...health },
      { role: "USER" },
    );
    assert.equal(result.kind, "health-data-forbidden", JSON.stringify(health));
    assert.deepEqual(denied.records.updates, []);
  }

  const response = await handleUpdatePatient(eventFor({ bloodType: "A+" }), {
    authorizeRequest: authorizedAs("USER"),
    updatePatient: setup().useCase,
    resourceType: "CLINIC",
  });
  assert.equal(response.statusCode, 403);
  assert.deepEqual(JSON.parse(response.body), {
    message: "Solo el personal sanitario puede editar los datos de salud",
  });
});

test("Marcar «sin alergias conocidas» o anotar una alergia sella la revisión; desmarcarla sin alergias la borra", async () => {
  const cases: [unknown, PatientRecordChange["allergiesReview"]][] = [
    [{ allergiesReviewed: true }, "stamp"],
    [{ allergies: ["Látex"] }, "stamp"],
    [{ allergiesReviewed: false, allergies: ["Látex"] }, "stamp"],
    [{ allergiesReviewed: false }, "clear"],
    [{ allergiesReviewed: false, allergies: [] }, "clear"],
    // Vaciar la lista sin tocar la casilla deja la revisión como estaba.
    [{ allergies: [] }, undefined],
    [{ name: "Lucía" }, undefined],
  ];
  for (const [body, review] of cases) {
    const { useCase, records } = setup();
    await edit(useCase, body);
    assert.equal(
      records.updates[0]?.change.allergiesReview,
      review,
      JSON.stringify(body),
    );
    assert.equal(
      "allergiesReviewed" in (records.updates[0]?.change ?? {}),
      false,
    );
  }
});

test("Editar guarda quién y cuándo.", async () => {
  const { useCase, records } = setup();
  await edit(useCase, {
    email: "lucia.torres@example.com",
    documentNumber: "87654321",
    documentType: "CE",
  });
  assert.deepEqual(records.updates, [
    {
      patientId: PATIENT,
      accountId: ACCOUNT,
      change: { email: "lucia.torres@example.com", allergiesReview: undefined },
      edit: { by: EDITOR, at: NOW },
    },
  ]);
});

test("un campo inválido responde 400 con su mensaje en español, sin cambiar nada", async () => {
  const cases: [unknown, string][] = [
    [{ name: "   " }, "Escribe el nombre"],
    [{ lastName: null }, "Escribe el apellido"],
    [{ email: "no-es-correo" }, "Escribe un correo válido"],
    [{ birthDate: "04/05/1990" }, "La fecha de nacimiento no es válida"],
    [{ allergies: ["Látex", " "] }, "Escribe cada alergia"],
    [{ allergiesReviewed: "sí" }, "La revisión de alergias no es válida"],
    [{ background: "x".repeat(5001) }, "Escribe hasta 5000 caracteres"],
    [undefined, "Los datos del paciente no son válidos"],
    [[], "Los datos del paciente no son válidos"],
  ];
  for (const [body, message] of cases) {
    const { useCase, records } = setup();
    assert.deepEqual(await edit(useCase, body), { kind: "invalid", message });
    assert.deepEqual(records.updates, []);
  }

  const response = await handleUpdatePatient(
    { ...eventFor({}), body: "{roto" },
    {
      authorizeRequest: authorizedAs("ADMIN"),
      updatePatient: setup().useCase,
      resourceType: "CLINIC",
    },
  );
  assert.equal(response.statusCode, 400);
});

test("En Gratis, editar responde 402, también con un cuerpo o un id inválidos", async () => {
  for (const plan of ["FREE", null] as const) {
    const { useCase, records } = setup({ plan });
    assert.equal((await edit(useCase, { name: "Lucía" })).kind, "not-in-plan");
    assert.equal(
      (await edit(useCase, { name: "" }, { patientId: "x" })).kind,
      "not-in-plan",
    );
    assert.deepEqual(records.updates, []);
  }
});

test("una ficha fuera del alcance, de otra cuenta, o que cambió antes de escribir responde 404", async () => {
  const outOfScope = setup({ appointments: [appointmentIn(SURCO)] });
  assert.equal(
    (await edit(outOfScope.useCase, { name: "Ana" })).kind,
    "not-found",
  );

  const otherAccount = setup({ patient: record({ accountId: OTHER_ACCOUNT }) });
  assert.equal(
    (await edit(otherAccount.useCase, { name: "Ana" })).kind,
    "not-found",
  );

  const invalidId = setup();
  assert.equal(
    (await edit(invalidId.useCase, { name: "Ana" }, { patientId: "x" })).kind,
    "not-found",
  );

  // La escritura condiciona la cuenta: si la ficha ya no es de la cuenta, 404.
  const raced = setup({ writable: false });
  assert.equal((await edit(raced.useCase, { name: "Ana" })).kind, "not-found");

  for (const records of [outOfScope, otherAccount, invalidId]) {
    assert.deepEqual(records.records.updates, []);
  }
});

test("el cuerpo se valida antes de buscar la ficha, y una ficha fuera del alcance responde 404 antes que el 403 por datos de salud", async () => {
  const invalidOnMissing = setup();
  assert.equal(
    (
      await edit(
        invalidOnMissing.useCase,
        { name: "" },
        { patientId: "01M6MSQWFCK15Q3X04AQEQ0P09" },
      )
    ).kind,
    "invalid",
  );
  const outOfScope = setup({ appointments: [appointmentIn(SURCO)] });
  assert.equal(
    (await edit(outOfScope.useCase, { bloodType: "A+" }, { role: "USER" }))
      .kind,
    "not-found",
  );
});

test("Un miembro de la organización edita una ficha con citas en cualquiera de sus sedes", async () => {
  const { useCase, records } = setup({ appointments: [appointmentIn(SURCO)] });
  const response = await handleUpdatePatient(
    {
      ...eventFor({ insurer: "Rimac" }),
      pathParameters: { resourceId: ORGANIZATION, patientId: PATIENT },
    },
    {
      authorizeRequest: authorizedAs("USER"),
      updatePatient: useCase,
      resourceType: "ORGANIZATION",
    },
  );
  assert.equal(response.statusCode, 204);
  assert.equal(records.updates[0]?.change.insurer, "Rimac");
});

test("la ruta responde 204 al editar y pasa el usuario y el rol de la policy", async () => {
  const { useCase, records } = setup();
  const response = await handleUpdatePatient(
    eventFor({ insurer: "Pacífico" }),
    {
      authorizeRequest: authorizedAs("DOCTOR"),
      updatePatient: useCase,
      resourceType: "CLINIC",
    },
  );
  assert.equal(response.statusCode, 204);
  assert.equal(response.body, "");
  assert.deepEqual(records.updates[0]?.edit, { by: EDITOR, at: NOW });
});

function authorizedAs(role: MembershipRole) {
  return {
    execute: async () => ({
      kind: "authorized" as const,
      user: { id: EDITOR },
      membership: {
        resourceId: MIRAFLORES,
        resourceType: "CLINIC" as const,
        accountId: ACCOUNT,
        role,
      },
    }),
  } as never;
}

function eventFor(body: object) {
  return {
    body: JSON.stringify(body),
    headers: {},
    pathParameters: { resourceId: MIRAFLORES, patientId: PATIENT },
    requestContext: { authorizer: { claims: { sub: "cognito-sub" } } },
  };
}
