import assert from "node:assert/strict";
import { test } from "node:test";
import { GetDoctorSlotsUseCase } from "../../../src/subdomains/appointments/application/get-doctor-slots.usecase";
import { ManagedAppointmentViews } from "../../../src/subdomains/appointments/application/get-managed-appointment.usecase";
import { ManagedAppointments } from "../../../src/subdomains/appointments/application/managed-appointment";
import {
  type RescheduleManagedAppointmentDependencies,
  RescheduleManagedAppointmentUseCase,
} from "../../../src/subdomains/appointments/application/reschedule-managed-appointment.usecase";
import { createAppointment } from "../../../src/subdomains/appointments/domain/appointment.entity";
import {
  accessTokenOf,
  createAccessSecret,
} from "../../../src/subdomains/appointments/domain/appointment-access";
import { handleRescheduleManagedAppointment } from "../../../src/subdomains/appointments/handlers/reschedule-managed-appointment.http";
import type {
  DoctorRescheduleNotice,
  PatientRescheduleNotice,
} from "../../../src/subdomains/appointments/application/ports/self-management-emails.port";
import {
  InMemoryAccountPlans,
  InMemoryAppointments,
  InMemoryBookingDirectory,
  InMemoryOwnerContacts,
} from "../../fakes";

const ACCOUNT = "01M6MSQWFCK15Q3X04AQEQ0SA1";
const ORGANIZATION = "01M6MSQWFCK15Q3X04AQEQ0SB1";
const SEDE = "01M6MSQWFCK15Q3X04AQEQ0SC1";
const ANA = "01M6MSQWFCK15Q3X04AQEQ0SD1";
const PATIENT = "01M6MSQWFCK15Q3X04AQEQ0SE1";
// Domingo 20 de diciembre de 2026, 08:00 de Lima. La cita es el lunes 21, 9:00.
const NOW = new Date("2026-12-20T13:00:00.000Z");
// Domingo 20, 21:30 de Lima: faltan 11 horas y media para la cita.
const LATE = new Date("2026-12-21T02:30:00.000Z");
const slot = (date: string, time: string) => `${SEDE}#${ANA}#${date}T${time}`;

class RecordingRescheduleEmails {
  readonly patients: PatientRescheduleNotice[] = [];
  readonly doctors: DoctorRescheduleNotice[] = [];
  failPatient = false;

  async sendRescheduleToPatient(notice: PatientRescheduleNotice) {
    if (this.failPatient) throw new Error("SES no disponible");
    this.patients.push(notice);
  }

  async sendRescheduleToDoctor(notice: DoctorRescheduleNotice) {
    this.doctors.push(notice);
  }
}

const setup = () => {
  const access = createAccessSecret();
  const appointment = createAppointment(
    {
      accountId: ACCOUNT,
      organizationId: ORGANIZATION,
      clinicId: SEDE,
      doctorUserId: ANA,
      patientId: PATIENT,
      specialty: "Pediatría",
      wall: { date: "2026-12-21", time: "09:00" },
      accessSecretHash: access.secretHash,
      contactEmail: "lucia.reserva@example.com",
    },
    new Date("2026-12-14T15:10:00.000Z"),
  );
  const appointments = new InMemoryAppointments();
  appointments.appointments.push(appointment);
  appointments.takenSlots.add(slot("2026-12-21", "09:00"));
  appointments.bookingsByMonth.set(`${ACCOUNT}#2026-12`, 1);
  const plans = new InMemoryAccountPlans();
  plans.plans.set(ACCOUNT, "CONSULTORIO");
  const directory = new InMemoryBookingDirectory();
  directory.clinics.set(SEDE, {
    id: SEDE,
    name: "Sede Miraflores",
    address: "Av. Larco 123",
    accountId: ACCOUNT,
    organizationId: ORGANIZATION,
    patientContact: null,
  });
  directory.doctorMemberships.set(SEDE, [
    { userId: ANA, specialties: ["Pediatría"] },
  ]);
  directory.names.set(ANA, {
    givenName: "Ana",
    familyName: "Rojas",
    treatment: "DRA",
  });
  directory.schedules.set(
    `${SEDE}#${ANA}`,
    [0, 1, 2, 3, 4, 5, 6].map((dayOfWeek) => ({
      dayOfWeek,
      startTime: "09:00",
      endTime: "11:00",
    })),
  );
  const contacts = new InMemoryOwnerContacts();
  contacts.users.set(ANA, {
    email: "ana@example.com",
    givenName: "Ana",
    familyName: "Rojas",
  });
  const emails = new RecordingRescheduleEmails();
  const token = accessTokenOf(appointment.id, access.secret);
  const useCase = (
    overrides: Partial<RescheduleManagedAppointmentDependencies> = {},
    now = NOW,
  ) =>
    new RescheduleManagedAppointmentUseCase({
      managed: new ManagedAppointments(appointments, plans),
      views: new ManagedAppointmentViews(directory),
      appointments,
      doctorSlots: new GetDoctorSlotsUseCase(
        directory,
        appointments,
        () => now,
      ),
      directory,
      contacts,
      emails,
      now: () => now,
      ...overrides,
    });
  const call = async (
    body: Record<string, unknown>,
    now = NOW,
    overrides: Partial<RescheduleManagedAppointmentDependencies> = {},
  ) => {
    const response = await handleRescheduleManagedAppointment(
      { body: JSON.stringify({ token, ...body }), headers: {} },
      { rescheduleManagedAppointment: useCase(overrides, now) },
    );
    return { status: response.statusCode, body: JSON.parse(response.body) };
  };
  return { appointment, appointments, emails, token, call, useCase };
};

const stored = (flow: ReturnType<typeof setup>) =>
  flow.appointments.appointments[0];

test("a un horario libre del mismo médico, a 12 horas o más, mueve la cita, libera el horario anterior y toma el nuevo", async () => {
  const flow = setup();

  const { status, body } = await flow.call({
    scheduledAt: "2026-12-22T10:30",
    expectedScheduledAt: "2026-12-21T09:00",
  });

  assert.equal(status, 200);
  assert.equal(body.date, "2026-12-22");
  assert.equal(body.time, "10:30");
  assert.equal(body.rescheduleBlockedBy, "LIMIT");
  assert.deepEqual(stored(flow).wall, { date: "2026-12-22", time: "10:30" });
  assert.equal(stored(flow).rescheduleCount, 1);
  assert.equal(
    flow.appointments.takenSlots.has(slot("2026-12-21", "09:00")),
    false,
  );
  assert.equal(
    flow.appointments.takenSlots.has(slot("2026-12-22", "10:30")),
    true,
  );
});

test("reprogramar no suma una reserva al mes", async () => {
  const flow = setup();

  await flow.call({ scheduledAt: "2026-12-22T10:30" });

  assert.equal(flow.appointments.bookingsByMonth.get(`${ACCOUNT}#2026-12`), 1);
  assert.equal(stored(flow).bookingMonth, "2026-12");
});

test("una segunda vez responde 409 RESCHEDULE_NOT_ALLOWED", async () => {
  const flow = setup();
  await flow.call({ scheduledAt: "2026-12-22T10:30" });

  const { status, body } = await flow.call({ scheduledAt: "2026-12-23T10:30" });

  assert.equal(status, 409);
  assert.equal(body.code, "RESCHEDULE_NOT_ALLOWED");
  assert.match(body.message, /ya se reprogramó una vez/);
  assert.deepEqual(stored(flow).wall, { date: "2026-12-22", time: "10:30" });
});

test("a menos de 12 horas de la cita responde 409 y no cambia nada", async () => {
  const flow = setup();

  const { status, body } = await flow.call(
    { scheduledAt: "2026-12-23T10:30" },
    LATE,
  );

  assert.equal(status, 409);
  assert.deepEqual(body, {
    message:
      "Ya no puedes cambiar esta cita desde este enlace porque faltan menos de 12 horas.",
    code: "RESCHEDULE_NOT_ALLOWED",
  });
  assert.deepEqual(stored(flow).wall, { date: "2026-12-21", time: "09:00" });
  assert.equal(stored(flow).rescheduleCount, 0);
});

test("un horario tomado, a menos de 12 horas o fuera de los días del portal responde 409 SLOT_TAKEN", async () => {
  const takenByOther = setup();
  takenByOther.appointments.appointments.push(
    createAppointment(
      {
        ...takenByOther.appointment,
        wall: { date: "2026-12-22", time: "10:30" },
      },
      NOW,
    ),
  );

  const cases = [
    [takenByOther, "2026-12-22T10:30", "martes 22 de diciembre, 10:30"],
    // Hoy a las 10:30: faltan dos horas y media.
    [setup(), "2026-12-20T10:30", "domingo 20 de diciembre, 10:30"],
    // Más allá de los 366 días del portal.
    [setup(), "2027-12-22T10:30", "miércoles 22 de diciembre, 10:30"],
    // Fuera del horario del médico.
    [setup(), "2026-12-22T15:00", "martes 22 de diciembre, 15:00"],
  ] as const;
  for (const [flow, scheduledAt, when] of cases) {
    const { status, body } = await flow.call({ scheduledAt });
    assert.equal(status, 409, scheduledAt);
    assert.deepEqual(body, {
      message: `Otro paciente acaba de tomar el horario del ${when}. Elige otro.`,
      code: "SLOT_TAKEN",
    });
    assert.deepEqual(stored(flow).wall, { date: "2026-12-21", time: "09:00" });
  }
});

test("si otro paciente toma el horario mientras se reprograma, responde 409 SLOT_TAKEN y no cambia nada", async () => {
  const flow = setup();
  // La reserva llega entre que se vio el horario libre y la transacción.
  flow.appointments.takenSlots.add(slot("2026-12-22", "10:30"));

  const { status, body } = await flow.call({ scheduledAt: "2026-12-22T10:30" });

  assert.equal(status, 409);
  assert.equal(body.code, "SLOT_TAKEN");
  assert.equal(stored(flow).rescheduleCount, 0);
});

test("una cita cancelada, o con otra hora que expectedScheduledAt, responde 409 APPOINTMENT_CHANGED", async () => {
  const cancelled = setup();
  stored(cancelled).status = "CANCELLED";
  const moved = setup();

  for (const [flow, body] of [
    [cancelled, { scheduledAt: "2026-12-22T10:30" }],
    [
      moved,
      {
        scheduledAt: "2026-12-22T10:30",
        expectedScheduledAt: "2026-12-21T10:00",
      },
    ],
  ] as const) {
    const response = await flow.call(body);
    assert.equal(response.status, 409);
    assert.equal(response.body.code, "APPOINTMENT_CHANGED");
  }
  assert.equal(stored(moved).rescheduleCount, 0);
});

test("una hora que no es de pared responde 400 y no cambia nada", async () => {
  for (const scheduledAt of [undefined, "mañana", "2026-02-30T09:00"]) {
    const flow = setup();
    const { status, body } = await flow.call({ scheduledAt });
    assert.equal(status, 400, String(scheduledAt));
    assert.match(body.message, /fecha y hora/);
    assert.equal(stored(flow).rescheduleCount, 0);
  }
});

test("con un link que no sirve responde 404 y no cambia nada", async () => {
  const flow = setup();
  const invented = accessTokenOf(
    flow.appointment.id,
    createAccessSecret().secret,
  );

  const { status, body } = await flow.call({
    token: invented,
    scheduledAt: "2026-12-22T10:30",
  });

  assert.equal(status, 404);
  assert.equal(body.code, "NOT_FOUND");
  assert.equal(stored(flow).rescheduleCount, 0);
});

test("mover la cita a su misma hora responde 409 SLOT_TAKEN sin llegar a la transacción", async () => {
  const flow = setup();
  // Como si el índice todavía no viera la cita: su horario parece libre.
  flow.appointments.findBlockingWallTimes = async () => [];
  let transactions = 0;
  flow.appointments.reschedule = async () => {
    transactions += 1;
    return "rescheduled";
  };

  const { status, body } = await flow.call({ scheduledAt: "2026-12-21T09:00" });

  assert.equal(status, 409);
  assert.equal(body.code, "SLOT_TAKEN");
  assert.equal(transactions, 0);
});

test("avisa al paciente y al médico, con la hora anterior y la nueva", async () => {
  const flow = setup();

  await flow.call({ scheduledAt: "2026-12-22T10:30" });

  assert.deepEqual(flow.emails.patients, [
    {
      // Al correo de la reserva, con el link y sin nombre.
      to: "lucia.reserva@example.com",
      accessToken: flow.token,
      scheduledAt: "martes, 22 de diciembre de 2026, 10:30 a. m.",
      dayMonth: "22/12",
      time: "10:30",
      durationMinutes: 30,
      specialty: "Pediatría",
      doctorName: "Dra. Ana Rojas",
      clinicName: "Sede Miraflores",
      clinicAddress: "Av. Larco 123",
    },
  ]);
  assert.deepEqual(flow.emails.doctors, [
    {
      to: "ana@example.com",
      doctorName: "Ana",
      doctorFullName: "Dra. Ana Rojas",
      clinicName: "Sede Miraflores",
      previousScheduledAt: "lunes, 21 de diciembre de 2026, 9:00 a. m.",
      scheduledAt: "martes, 22 de diciembre de 2026, 10:30 a. m.",
      durationMinutes: 30,
      specialty: "Pediatría",
      accountId: ACCOUNT,
      clinicId: SEDE,
    },
  ]);
});

test("si falla un correo, la cita queda reprogramada igual, el otro aviso sale y responde 200", async () => {
  const flow = setup();
  flow.emails.failPatient = true;
  const logged: unknown[] = [];
  const original = console.error;
  console.error = (...args: unknown[]) => logged.push(...args);
  try {
    const { status } = await flow.call({ scheduledAt: "2026-12-22T10:30" });
    assert.equal(status, 200);
  } finally {
    console.error = original;
  }
  assert.equal(stored(flow).rescheduleCount, 1);
  assert.equal(flow.emails.doctors.length, 1);
  const log = JSON.stringify(logged);
  assert.ok(!log.includes(flow.token));
  assert.ok(!log.includes("@example.com"));
});

test("si no se reprograma, no avisa a nadie", async () => {
  const flow = setup();

  await flow.call({ scheduledAt: "2026-12-22T15:00" });

  assert.equal(flow.emails.patients.length + flow.emails.doctors.length, 0);
});

test("si fallan las lecturas de los avisos, la cita queda reprogramada y responde 200 sin correos", async () => {
  const flow = setup();
  const original = console.error;
  console.error = () => {};
  try {
    const { status } = await flow.call(
      { scheduledAt: "2026-12-22T10:30" },
      NOW,
      {
        contacts: {
          findUser: async () => {
            throw new Error("DynamoDB no disponible");
          },
        },
      },
    );
    assert.equal(status, 200);
  } finally {
    console.error = original;
  }
  assert.equal(stored(flow).rescheduleCount, 1);
  assert.equal(flow.emails.patients.length + flow.emails.doctors.length, 0);
});
