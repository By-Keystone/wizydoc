import assert from "node:assert/strict";
import { test } from "node:test";
import { CancelManagedAppointmentUseCase } from "../../../src/subdomains/appointments/application/cancel-managed-appointment.usecase";
import { ManagedAppointmentViews } from "../../../src/subdomains/appointments/application/get-managed-appointment.usecase";
import { ManagedAppointments } from "../../../src/subdomains/appointments/application/managed-appointment";
import type {
  DoctorCancellationNotice,
  ISelfManagementEmails,
  PatientCancellationNotice,
} from "../../../src/subdomains/appointments/application/ports/self-management-emails.port";
import { createAppointment } from "../../../src/subdomains/appointments/domain/appointment.entity";
import {
  accessTokenOf,
  createAccessSecret,
} from "../../../src/subdomains/appointments/domain/appointment-access";
import {
  createPatient,
  documentNumberSchema,
} from "../../../src/subdomains/appointments/domain/patient.entity";
import { handleCancelManagedAppointment } from "../../../src/subdomains/appointments/handlers/cancel-managed-appointment.http";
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
// Lunes 14 de diciembre de 2026, 10:10 de Lima. La cita es el lunes 21, 9:00.
const NOW = new Date("2026-12-14T15:10:00.000Z");
// Domingo 20, 21:30 de Lima: faltan 11 horas y media.
const LATE = new Date("2026-12-21T02:30:00.000Z");
const SLOT = `${SEDE}#${ANA}#2026-12-21T09:00`;

class RecordingCancellationEmails
  implements Pick<ISelfManagementEmails, "sendToPatient" | "sendToDoctor">
{
  readonly patients: PatientCancellationNotice[] = [];
  readonly doctors: DoctorCancellationNotice[] = [];
  failPatient = false;
  failDoctor = false;

  async sendToPatient(notice: PatientCancellationNotice) {
    if (this.failPatient) throw new Error("SES no disponible");
    this.patients.push(notice);
  }

  async sendToDoctor(notice: DoctorCancellationNotice) {
    if (this.failDoctor) throw new Error("SES no disponible");
    this.doctors.push(notice);
  }
}

const setup = () => {
  const patient = createPatient(
    ACCOUNT,
    {
      name: "Lucía",
      lastName: "Torres",
      document: { type: "DNI", number: documentNumberSchema.parse("12345678") },
      phone: "+51987654321",
      email: "lucia@example.com",
      birthDate: "1990-05-04",
    },
    NOW,
  );
  const access = createAccessSecret();
  const appointment = createAppointment(
    {
      accountId: ACCOUNT,
      organizationId: ORGANIZATION,
      clinicId: SEDE,
      doctorUserId: ANA,
      patientId: patient.id,
      specialty: "Pediatría",
      wall: { date: "2026-12-21", time: "09:00" },
      accessSecretHash: access.secretHash,
      contactEmail: "lucia.reserva@example.com",
    },
    NOW,
  );
  const appointments = new InMemoryAppointments();
  appointments.appointments.push(appointment);
  appointments.patients.set(patient.id, patient);
  appointments.takenSlots.add(SLOT);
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
  directory.names.set(ANA, {
    givenName: "Ana",
    familyName: "Rojas",
    treatment: "DRA",
  });
  const contacts = new InMemoryOwnerContacts();
  contacts.users.set(ANA, {
    email: "ana@example.com",
    givenName: "Ana",
    familyName: "Rojas",
  });
  const emails = new RecordingCancellationEmails();
  const token = accessTokenOf(appointment.id, access.secret);
  const call = async (body: Record<string, unknown>, now = NOW) => {
    const response = await handleCancelManagedAppointment(
      { body: JSON.stringify({ token, ...body }), headers: {} },
      {
        cancelManagedAppointment: new CancelManagedAppointmentUseCase({
          managed: new ManagedAppointments(appointments, plans),
          views: new ManagedAppointmentViews(directory),
          appointments,
          directory,
          contacts,
          emails,
          now: () => now,
        }),
      },
    );
    return { status: response.statusCode, body: JSON.parse(response.body) };
  };
  return { appointment, appointments, emails, token, call };
};

test("a 12 horas o más, con un motivo de la lista, cancela, libera el horario y responde la cita cancelada", async () => {
  const flow = setup();

  const { status, body } = await flow.call({
    reason: "CANNOT_MAKE_IT",
    expectedScheduledAt: "2026-12-21T09:00",
  });

  assert.equal(status, 200);
  assert.equal(body.status, "CANCELLED");
  assert.equal(body.canCancel, false);
  const [stored] = flow.appointments.appointments;
  assert.equal(stored.status, "CANCELLED");
  assert.equal(stored.cancellationReason, "CANNOT_MAKE_IT");
  assert.deepEqual(stored.cancelledAt, NOW);
  assert.equal(flow.appointments.takenSlots.has(SLOT), false);
});

test("la reserva cancelada sigue contando en el tope del mes", async () => {
  const flow = setup();

  await flow.call({ reason: "NO_LONGER_NEEDED" });

  assert.equal(flow.appointments.bookingsByMonth.get(`${ACCOUNT}#2026-12`), 1);
});

test("sin motivo, o con uno que no es de la lista, responde 400", async () => {
  for (const body of [{}, { reason: "OTRO" }, { reason: "" }]) {
    const flow = setup();
    const { status, body: response } = await flow.call(body);
    assert.equal(status, 400);
    assert.deepEqual(response, {
      message: "Indica el motivo de la cancelación.",
    });
    assert.equal(flow.appointments.appointments[0].status, "PENDING");
  }
});

test("una hora esperada mal escrita responde 400 y no cancela", async () => {
  const flow = setup();

  const { status } = await flow.call({
    reason: "CANNOT_MAKE_IT",
    expectedScheduledAt: "2026-02-30T09:00",
  });

  assert.equal(status, 400);
  assert.equal(flow.appointments.appointments[0].status, "PENDING");
});

test("a menos de 12 horas responde 409 y no cancela", async () => {
  const flow = setup();

  const { status, body } = await flow.call({ reason: "CANNOT_MAKE_IT" }, LATE);

  assert.equal(status, 409);
  assert.deepEqual(body, {
    message:
      "Ya no puedes cambiar esta cita desde este enlace porque faltan menos de 12 horas.",
    code: "CANCEL_NOT_ALLOWED",
  });
  assert.equal(flow.appointments.appointments[0].status, "PENDING");
  assert.equal(flow.appointments.takenSlots.has(SLOT), true);
});

test("una cita ya cancelada, o con otra hora que expectedScheduledAt, responde 409 APPOINTMENT_CHANGED", async () => {
  const cancelled = setup();
  await cancelled.call({ reason: "CANNOT_MAKE_IT" });
  const again = await cancelled.call({ reason: "CANNOT_MAKE_IT" });

  const moved = setup();
  const otherTime = await moved.call({
    reason: "CANNOT_MAKE_IT",
    expectedScheduledAt: "2026-12-21T10:00",
  });

  for (const { status, body } of [again, otherTime]) {
    assert.equal(status, 409);
    assert.equal(body.code, "APPOINTMENT_CHANGED");
  }
  assert.equal(moved.appointments.appointments[0].status, "PENDING");
  // Sólo el primer pedido avisa.
  assert.equal(cancelled.emails.doctors.length, 1);
});

test("si la cita cambia entre leerla y cancelarla, responde 409 APPOINTMENT_CHANGED", async () => {
  const flow = setup();
  // Otra pestaña la mueve justo después de que este pedido la leyó.
  const original = flow.appointments.cancel.bind(flow.appointments);
  flow.appointments.cancel = async (cancellation) => {
    flow.appointments.appointments[0].wall = {
      date: "2026-12-22",
      time: "09:00",
    };
    return original(cancellation);
  };

  const { status, body } = await flow.call({ reason: "CANNOT_MAKE_IT" });

  assert.equal(status, 409);
  assert.equal(body.code, "APPOINTMENT_CHANGED");
  assert.equal(flow.emails.patients.length, 0);
});

test("avisa al paciente y al médico, con el motivo", async () => {
  const flow = setup();

  await flow.call({ reason: "SEEN_ELSEWHERE" });

  assert.deepEqual(flow.emails.patients, [
    // Al correo de la reserva, que ya recibió el link; no al de la ficha.
    { to: "lucia.reserva@example.com", accessToken: flow.token },
  ]);
  assert.deepEqual(flow.emails.doctors, [
    {
      to: "ana@example.com",
      doctorName: "Ana",
      clinicName: "Sede Miraflores",
      scheduledAt: "lunes, 21 de diciembre de 2026, 9:00 a. m.",
      specialty: "Pediatría",
      reason: "Me atenderé en otro lugar",
      accountId: ACCOUNT,
      clinicId: SEDE,
    },
  ]);
});

test("si falla un correo, la cita queda cancelada igual, el otro aviso sale y responde 200", async () => {
  for (const failing of ["failPatient", "failDoctor"] as const) {
    const flow = setup();
    flow.emails[failing] = true;
    const logged: unknown[] = [];
    const original = console.error;
    console.error = (...args: unknown[]) => logged.push(...args);
    try {
      const { status } = await flow.call({ reason: "CANNOT_MAKE_IT" });
      assert.equal(status, 200, failing);
    } finally {
      console.error = original;
    }
    assert.equal(flow.appointments.appointments[0].status, "CANCELLED");
    assert.equal(
      flow.emails.patients.length + flow.emails.doctors.length,
      1,
      failing,
    );
    // Sólo cuál aviso y el nombre del error: ni el token ni el correo.
    const log = JSON.stringify(logged);
    assert.ok(!log.includes(flow.token), failing);
    assert.ok(!log.includes("@example.com"), failing);
  }
});

test("una cita sin el correo de la reserva no avisa al paciente, pero sí al médico", async () => {
  const flow = setup();
  delete flow.appointments.appointments[0].contactEmail;
  const original = console.error;
  console.error = () => {};
  try {
    await flow.call({ reason: "CANNOT_MAKE_IT" });
  } finally {
    console.error = original;
  }

  assert.equal(flow.emails.patients.length, 0);
  assert.equal(flow.emails.doctors.length, 1);
});

test("con un link que no sirve responde 404 y no cancela", async () => {
  const flow = setup();
  const invented = accessTokenOf(
    flow.appointment.id,
    createAccessSecret().secret,
  );

  for (const token of [invented, "nada", undefined]) {
    const { status, body } = await flow.call({
      token,
      reason: "CANNOT_MAKE_IT",
    });
    assert.equal(status, 404);
    assert.equal(body.code, "NOT_FOUND");
  }
  assert.equal(flow.appointments.appointments[0].status, "PENDING");
  assert.equal(flow.appointments.takenSlots.has(SLOT), true);
});
