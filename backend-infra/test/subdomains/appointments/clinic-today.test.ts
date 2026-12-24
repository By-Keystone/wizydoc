import assert from "node:assert/strict";
import { test } from "node:test";
import { AuthorizeRequestUseCase } from "../../../src/authorization/application/authorize-request.usecase";
import type { Membership } from "../../../src/authorization/domain/membership.entity";
import { GetClinicMetricsUseCase } from "../../../src/subdomains/appointments/application/get-clinic-metrics.usecase";
import { GetTodayAppointmentsUseCase } from "../../../src/subdomains/appointments/application/get-today-appointments.usecase";
import type { ClinicDayAppointment } from "../../../src/subdomains/appointments/application/ports/clinic-day.port";
import type { AccountPlan } from "../../../src/subdomains/appointments/domain/monthly-cap";
import { handleGetClinicMetrics } from "../../../src/subdomains/appointments/handlers/get-clinic-metrics.http";
import { handleGetTodayAppointments } from "../../../src/subdomains/appointments/handlers/get-today-appointments.http";
import {
  buildUser,
  InMemoryAccountPlans,
  InMemoryBookingDirectory,
  InMemoryClinicDay,
  InMemoryClinicOrganizations,
  InMemoryUsers,
  privateEvent,
  readDeclaredPolicy,
} from "../../fakes";

// Los criterios de docs/spec/clinic-today/spec.md.

const todayPolicy = readDeclaredPolicy("GetTodayAppointmentsFunction");
const metricsPolicy = readDeclaredPolicy("GetClinicMetricsFunction");
const user = buildUser();
const ACCOUNT = user.accountId;
const ORG = "01M6MSQWFCK15Q3X04AQEQ0SB1";
const SEDE = "01M6MSQWFCK15Q3X04AQEQ0SC1";
const OTRA_SEDE = "01M6MSQWFCK15Q3X04AQEQ0SC2";
const OTRO_MEDICO = "01M6MSQWFCK15Q3X04AQEQ0SD2";
// Miércoles 23 de diciembre de 2026, 21:00 de Lima: en UTC ya es el 24.
const NOW = new Date("2026-12-24T02:00:00.000Z");

const membershipIn = (
  resourceId: string,
  role: Membership["role"],
  resourceType: Membership["resourceType"] = "CLINIC",
): Membership => ({ resourceId, resourceType, accountId: ACCOUNT, role });

let sequence = 0;
const appointmentAt = (
  scheduledAt: string,
  overrides: Partial<ClinicDayAppointment & { clinicId: string }> = {},
) => {
  sequence += 1;
  return {
    id: `01M6MSQWFCK15Q3X04AQEQ0A${String(sequence).padStart(2, "0")}`,
    clinicId: SEDE,
    doctorUserId: user.id,
    patientId: "01M6MSQWFCK15Q3X04AQEQ0SP1",
    specialty: "Pediatría",
    wallTime: "09:00",
    scheduledAt: new Date(scheduledAt),
    durationMinutes: 30,
    status: "PENDING" as const,
    ...overrides,
  };
};

const clinicFlow = ({
  memberships = [membershipIn(SEDE, "ADMIN")],
  plan = "CLINICA" as AccountPlan,
} = {}) => {
  const users = new InMemoryUsers([user]);
  users.memberships.set(user.id, memberships);
  const organizations = new InMemoryClinicOrganizations();
  organizations.organizationIds.set(SEDE, ORG);
  organizations.organizationIds.set(OTRA_SEDE, ORG);
  const clinicDay = new InMemoryClinicDay();
  clinicDay.patients.set("01M6MSQWFCK15Q3X04AQEQ0SP1", {
    name: "Luis",
    lastName: "Ramos",
    phone: "+51987654321",
  });
  const directory = new InMemoryBookingDirectory();
  directory.names.set(user.id, {
    givenName: "Ana",
    familyName: "Pérez",
    treatment: "DRA",
  });
  directory.names.set(OTRO_MEDICO, {
    givenName: "Luis",
    familyName: "Soto",
    treatment: null,
  });
  const plans = new InMemoryAccountPlans();
  plans.plans.set(ACCOUNT, plan);
  const authorize = (policy: typeof todayPolicy) =>
    new AuthorizeRequestUseCase(users, organizations, policy);
  return {
    clinicDay,
    directory,
    today: async (resourceId = SEDE) => {
      const response = await handleGetTodayAppointments(
        privateEvent({ resourceId }),
        {
          authorizeRequest: authorize(todayPolicy),
          getTodayAppointments: new GetTodayAppointmentsUseCase(
            clinicDay,
            directory,
            () => NOW,
          ),
        },
      );
      return { status: response.statusCode, body: JSON.parse(response.body) };
    },
    metrics: async (resourceId = SEDE) => {
      const response = await handleGetClinicMetrics(
        privateEvent({ resourceId }),
        {
          authorizeRequest: authorize(metricsPolicy),
          getClinicMetrics: new GetClinicMetricsUseCase(
            plans,
            clinicDay,
            directory,
            () => NOW,
          ),
        },
      );
      return { status: response.statusCode, body: JSON.parse(response.body) };
    },
  };
};

const doctorsWithSchedule = (
  flow: ReturnType<typeof clinicFlow>,
  userIds: string[],
) => {
  flow.directory.doctorMemberships.set(
    SEDE,
    userIds.map((userId) => ({ userId, specialties: ["Pediatría"] })),
  );
  for (const userId of userIds) {
    flow.directory.schedules.set(`${SEDE}#${userId}`, []);
  }
};

// Hoy en Lima: del 23 de diciembre a las 05:00 UTC al 24 a las 05:00 UTC.
const withTodaysAppointments = (flow: ReturnType<typeof clinicFlow>) => {
  flow.clinicDay.appointments.push(
    appointmentAt("2026-12-23T16:00:00.000Z", {
      doctorUserId: OTRO_MEDICO,
      wallTime: "11:00",
      specialty: "Cardiología",
    }),
    appointmentAt("2026-12-23T14:00:00.000Z", { wallTime: "09:00" }),
  );
};

test("un ADMIN de la sede ve las citas de hoy de todos sus médicos, ordenadas por hora, con la hora de pared, el estado, la especialidad, el médico y el nombre, el apellido y el teléfono del paciente", async () => {
  const flow = clinicFlow();
  withTodaysAppointments(flow);

  const { status, body } = await flow.today();

  assert.equal(status, 200);
  assert.deepEqual(
    body.appointments.map(
      ({ time, doctor }: { time: string; doctor: { displayName: string } }) => [
        time,
        doctor.displayName,
      ],
    ),
    [
      ["09:00", "Dra. Ana Pérez"],
      ["11:00", "Luis Soto"],
    ],
  );
  const [first] = body.appointments;
  assert.deepEqual(first, {
    id: first.id,
    scheduledAt: "2026-12-23T14:00:00.000Z",
    time: "09:00",
    durationMinutes: 30,
    status: "PENDING",
    specialty: "Pediatría",
    doctor: { name: "Ana", lastName: "Pérez", displayName: "Dra. Ana Pérez" },
    patient: { name: "Luis", lastName: "Ramos", phone: "+51987654321" },
  });
});

test("un DOCTOR ve sólo sus citas de hoy", async () => {
  const flow = clinicFlow({ memberships: [membershipIn(SEDE, "DOCTOR")] });
  withTodaysAppointments(flow);

  const { body } = await flow.today();

  assert.deepEqual(
    body.appointments.map(({ time }: { time: string }) => time),
    ["09:00"],
  );
});

test("el administrador de la organización que también es DOCTOR de la sede ve todas las citas de hoy", async () => {
  const flow = clinicFlow({
    memberships: [
      membershipIn(ORG, "ADMIN", "ORGANIZATION"),
      membershipIn(SEDE, "DOCTOR"),
    ],
  });
  withTodaysAppointments(flow);

  const { body } = await flow.today();

  assert.equal(body.appointments.length, 2);
});

test("no entran las citas de ayer ni las de mañana, con el corte a las 00:00 de Lima aunque en UTC sea otro día", async () => {
  const flow = clinicFlow();
  flow.clinicDay.appointments.push(
    // 23:30 del 22 en Lima.
    appointmentAt("2026-12-23T04:30:00.000Z", { wallTime: "23:30" }),
    // 00:00 del 23 en Lima.
    appointmentAt("2026-12-23T05:00:00.000Z", { wallTime: "00:00" }),
    // 23:30 del 23 en Lima: en UTC ya es el 24.
    appointmentAt("2026-12-24T04:30:00.000Z", { wallTime: "23:30" }),
    // 00:00 del 24 en Lima.
    appointmentAt("2026-12-24T05:00:00.000Z", { wallTime: "00:00" }),
  );

  const { body } = await flow.today();

  assert.deepEqual(
    body.appointments.map(
      ({ scheduledAt }: { scheduledAt: string }) => scheduledAt,
    ),
    ["2026-12-23T05:00:00.000Z", "2026-12-24T04:30:00.000Z"],
  );
});

test("no entran las citas de otra sede", async () => {
  const flow = clinicFlow({
    memberships: [
      membershipIn(SEDE, "ADMIN"),
      membershipIn(OTRA_SEDE, "ADMIN"),
    ],
  });
  flow.clinicDay.appointments.push(
    appointmentAt("2026-12-23T14:00:00.000Z", { clinicId: OTRA_SEDE }),
  );

  const { body } = await flow.today();

  assert.deepEqual(body.appointments, []);
});

test("una cita cancelada de hoy entra, con su estado", async () => {
  const flow = clinicFlow();
  flow.clinicDay.appointments.push(
    appointmentAt("2026-12-23T14:00:00.000Z", { status: "CANCELLED" }),
  );

  const { body } = await flow.today();

  assert.deepEqual(
    body.appointments.map(({ status }: { status: string }) => status),
    ["CANCELLED"],
  );
});

test("la respuesta no lleva el documento, el correo ni la fecha de nacimiento del paciente", async () => {
  const flow = clinicFlow();
  withTodaysAppointments(flow);

  const { body } = await flow.today();

  for (const { patient } of body.appointments) {
    assert.deepEqual(Object.keys(patient).sort(), [
      "lastName",
      "name",
      "phone",
    ]);
  }
});

test("sin citas, las citas de hoy responden 200 con la lista vacía", async () => {
  const { status, body } = await clinicFlow().today();

  assert.equal(status, 200);
  assert.deepEqual(body, { appointments: [] });
});

test("quien no es miembro de la sede recibe 404 en las citas de hoy y en las métricas, sin leerla", async () => {
  const flow = clinicFlow({ memberships: [membershipIn(OTRA_SEDE, "ADMIN")] });

  assert.equal((await flow.today()).status, 404);
  assert.equal((await flow.metrics()).status, 404);
  assert.deepEqual(flow.clinicDay.reads, []);
});

test("en Clínica o Red, un ADMIN recibe las citas de hoy, los médicos con horario y los miembros directos de la sede", async () => {
  for (const plan of ["CLINICA", "RED"] as const) {
    const flow = clinicFlow({ plan });
    withTodaysAppointments(flow);
    doctorsWithSchedule(flow, [user.id, OTRO_MEDICO]);
    flow.clinicDay.members.set(SEDE, 3);

    const { status, body } = await flow.metrics();

    assert.equal(status, 200, plan);
    assert.deepEqual(body, { appointments: 2, doctors: 2, memberships: 3 });
  }
});

test("un DOCTOR recibe sólo cuántas citas suyas hay hoy", async () => {
  const flow = clinicFlow({ memberships: [membershipIn(SEDE, "DOCTOR")] });
  withTodaysAppointments(flow);

  const { body } = await flow.metrics();

  assert.deepEqual(body, { appointments: 1 });
});

test("otro rol recibe sólo cuántas citas de la sede hay hoy", async () => {
  const flow = clinicFlow({ memberships: [membershipIn(SEDE, "USER")] });
  withTodaysAppointments(flow);

  const { body } = await flow.metrics();

  assert.deepEqual(body, { appointments: 2 });
  assert.equal(flow.clinicDay.reads.includes(`members ${SEDE}`), false);
});

test("en Gratis o Consultorio, las métricas responden 402 sin leer las citas", async () => {
  for (const plan of ["FREE", "CONSULTORIO"] as const) {
    const flow = clinicFlow({ plan });
    withTodaysAppointments(flow);

    const { status, body } = await flow.metrics();

    assert.equal(status, 402, plan);
    assert.deepEqual(body, {
      message: "Tu plan no incluye las métricas de la sede.",
    });
    assert.deepEqual(flow.clinicDay.reads, []);
  }
});

test("un médico sin horario no cuenta en doctors", async () => {
  const flow = clinicFlow();
  doctorsWithSchedule(flow, [user.id]);
  // OTRO_MEDICO es DOCTOR de la sede, pero su horario es de otra sede.
  flow.directory.doctorMemberships.get(SEDE)?.push({
    userId: OTRO_MEDICO,
    specialties: ["Cardiología"],
  });
  flow.directory.schedules.set(`${OTRA_SEDE}#${OTRO_MEDICO}`, []);

  const { body } = await flow.metrics();

  assert.equal(body.doctors, 1);
});

test("un horario sin su membership DOCTOR en la sede no cuenta en doctors", async () => {
  const flow = clinicFlow();
  doctorsWithSchedule(flow, [user.id]);
  flow.directory.schedules.set(`${SEDE}#${OTRO_MEDICO}`, []);

  const { body } = await flow.metrics();

  assert.equal(body.doctors, 1);
});

test("si a un médico le falta el nombre, su cita sale igual, con el nombre vacío", async () => {
  const flow = clinicFlow();
  withTodaysAppointments(flow);
  flow.directory.names.delete(OTRO_MEDICO);

  const { status, body } = await flow.today();

  assert.equal(status, 200);
  assert.deepEqual(
    body.appointments.map(
      ({ doctor }: { doctor: { displayName: string } }) => doctor.displayName,
    ),
    ["Dra. Ana Pérez", ""],
  );
});

// El índice de la sede sólo guarda las memberships directas: lo comprueba
// contracts.test.ts con los ítems que escribe organizations.
test("quien sólo hereda de la organización no cuenta en memberships", async () => {
  const flow = clinicFlow({
    memberships: [membershipIn(ORG, "ADMIN", "ORGANIZATION")],
  });
  // La sede sólo tiene un miembro directo; el administrador hereda.
  flow.clinicDay.members.set(SEDE, 1);

  const { status, body } = await flow.metrics();

  assert.equal(status, 200);
  assert.equal(body.memberships, 1);
});

test("las dos rutas exigen ser miembro de la sede, con cualquier rol", () => {
  for (const policy of [todayPolicy, metricsPolicy]) {
    assert.deepEqual(policy, { member: true, resourceType: "CLINIC" });
  }
});
