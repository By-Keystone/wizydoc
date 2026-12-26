import assert from "node:assert/strict";
import { test } from "node:test";
import { BookAppointmentUseCase } from "../../../src/subdomains/appointments/application/book-appointment.usecase";
import {
  BOOKING_OPTION_UNAVAILABLE,
  ReserveAppointmentUseCase,
  SLOT_UNAVAILABLE,
} from "../../../src/subdomains/appointments/application/reserve-appointment.usecase";
import {
  createPatient,
  documentNumberSchema,
} from "../../../src/subdomains/appointments/domain/patient.entity";
import { handleReserveAppointment } from "../../../src/subdomains/appointments/handlers/reserve-appointment.http";
import {
  APPOINTMENT_CREATED,
  BOOKING_CLOSED,
  RESERVE_APPOINTMENT_FAILED,
} from "../../../src/subdomains/appointments/handlers/http-messages";
import type { AccountPlan } from "../../../src/subdomains/appointments/domain/monthly-cap";
import {
  InMemoryAccountPlans,
  InMemoryAppointmentEmails,
  InMemoryAppointments,
  InMemoryBookingDirectory,
  InMemoryMissedBookings,
  InMemoryOwnerContacts,
} from "../../fakes";
import { MissedBookingRecorder } from "../../../src/subdomains/appointments/application/missed-booking-recorder";
import { MonthlyCapNotifier } from "../../../src/subdomains/appointments/application/monthly-cap-notifier";
import { ManagedAppointments } from "../../../src/subdomains/appointments/application/managed-appointment";

const ACCOUNT = "01M6MSQWFCK15Q3X04AQEQ0SA1";
const OTHER_ACCOUNT = "01M6MSQWFCK15Q3X04AQEQ0SA2";
const ORGANIZATION = "01M6MSQWFCK15Q3X04AQEQ0SB1";
const SEDE = "01M6MSQWFCK15Q3X04AQEQ0SC1";
const ANA = "01M6MSQWFCK15Q3X04AQEQ0SD1";
// Lunes 14 de diciembre de 2026, 10:10 de Lima.
const NOW = new Date("2026-12-14T15:10:00.000Z");

const validBody = (overrides: Record<string, unknown> = {}) => ({
  clinicId: SEDE,
  doctorUserId: ANA,
  specialty: "Pediatría",
  date: "2026-12-21",
  time: "09:00",
  patient: {
    name: "Lucía",
    lastName: "Torres",
    documentType: "DNI",
    documentNumber: "12345678",
    phone: "+51 987 654 321",
    email: "lucia@example.com",
    birthDate: "1990-05-04",
  },
  ...overrides,
});

const withPatient = (patient: Record<string, unknown>) =>
  validBody({ patient: { ...validBody().patient, ...patient } });

const reserveFlow = ({
  plan = "FREE" as AccountPlan,
  seesTakenSlots = true,
  now = NOW,
} = {}) => {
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
  directory.schedules.set(`${SEDE}#${ANA}`, [
    { dayOfWeek: 1, startTime: "09:00", endTime: "13:00" },
  ]);
  directory.names.set(ANA, {
    givenName: "Ana",
    familyName: "Pérez",
    treatment: "DRA",
  });
  const appointments = new InMemoryAppointments();
  const plans = new InMemoryAccountPlans();
  plans.plans.set(ACCOUNT, plan);
  const emails = new InMemoryAppointmentEmails();
  const missedBookings = new InMemoryMissedBookings();
  const owners = new InMemoryOwnerContacts();
  owners.owners.set(ACCOUNT, {
    email: "dueno@example.com",
    givenName: "Ana",
    familyName: "Pérez",
  });
  return {
    directory,
    appointments,
    plans,
    emails,
    missedBookings,
    owners,
    call: async (body: unknown = validBody()) => {
      const response = await handleReserveAppointment(
        { body: JSON.stringify(body), headers: {} },
        {
          reserveAppointment: new ReserveAppointmentUseCase(
            directory,
            // Sin ver las citas, la segunda reserva llega a la transacción:
            // así se prueba la carrera entre dos reservas del mismo horario.
            seesTakenSlots
              ? appointments
              : { findBlockingWallTimes: async () => [] },
            plans,
            new BookAppointmentUseCase(
              appointments,
              () => now,
              async () => {},
            ),
            emails,
            new MissedBookingRecorder(missedBookings, () => now),
            new MonthlyCapNotifier(appointments, owners, emails),
            () => now,
          ),
          now: () => now,
        },
      );
      return { status: response.statusCode, body: JSON.parse(response.body) };
    },
  };
};

test("una reserva válida responde 201, crea la cita PENDING y manda el correo de confirmación al correo que se escribió", async () => {
  const flow = reserveFlow();

  const { status, body } = await flow.call();

  assert.equal(status, 201);
  assert.deepEqual(body, { message: APPOINTMENT_CREATED });
  const [created] = flow.appointments.appointments;
  assert.equal(created.status, "PENDING");
  assert.deepEqual(created.wall, { date: "2026-12-21", time: "09:00" });
  assert.equal(flow.emails.sent.length, 1);
  assert.equal(flow.emails.sent[0].to, "lucia@example.com");
});

test("el correo lleva el nombre escrito, el médico con su nombre público, la especialidad, la sede con su dirección y la fecha y la hora de Lima", async () => {
  // El nombre va enmascarado: docs/spec/booking-masked-name/spec.md.
  const flow = reserveFlow();

  await flow.call();

  assert.deepEqual(flow.emails.sent[0], {
    to: "lucia@example.com",
    patientName: "Lu*** To****",
    doctorName: "Dra. Ana Pérez",
    specialty: "Pediatría",
    clinicName: "Sede Miraflores",
    clinicAddress: "Av. Larco 123",
    scheduledAt: "lunes, 21 de diciembre de 2026, 9:00 a. m.",
  });
});

test("con un documento que ya tiene ficha en la cuenta, el correo y la respuesta usan lo que se escribió, no los datos de la ficha", async () => {
  const flow = reserveFlow();
  const ficha = createPatient(
    ACCOUNT,
    {
      name: "Otra persona",
      lastName: "Ruiz",
      document: { type: "DNI", number: documentNumberSchema.parse("12345678") },
      phone: "+51911111111",
      email: "otra@example.com",
      birthDate: "1980-01-01",
    },
    NOW,
  );
  flow.appointments.patients.set(ficha.id, ficha);
  flow.appointments.documents.set(`${ACCOUNT}#DNI#12345678`, ficha.id);

  const { status, body } = await flow.call();

  assert.equal(status, 201);
  assert.deepEqual(body, { message: APPOINTMENT_CREATED });
  assert.equal(flow.emails.sent[0].to, "lucia@example.com");
  assert.equal(flow.emails.sent[0].patientName, "Lu*** To****");
  assert.equal(flow.appointments.appointments[0].patientId, ficha.id);
  assert.equal(flow.appointments.patients.get(ficha.id)?.name, "Otra persona");
});

test("la cuenta y la organización de la cita son las de la sede, aunque el cuerpo traiga otras", async () => {
  const flow = reserveFlow();

  await flow.call(
    validBody({ accountId: OTHER_ACCOUNT, organizationId: OTHER_ACCOUNT }),
  );

  const [created] = flow.appointments.appointments;
  assert.equal(created.accountId, ACCOUNT);
  assert.equal(created.organizationId, ORGANIZATION);
});

test("cada regla de la entrada responde 400 con su mensaje", async () => {
  const cases: [unknown, string][] = [
    [withPatient({ name: "   " }), "Escribe tu nombre"],
    [withPatient({ name: "a".repeat(81) }), "Tu nombre es demasiado largo"],
    [withPatient({ lastName: "" }), "Escribe tu apellido"],
    [
      withPatient({ lastName: "a".repeat(81) }),
      "Tu apellido es demasiado largo",
    ],
    [withPatient({ phone: "987654321" }), "Revisa tu número de teléfono"],
    [withPatient({ email: "no-es-correo" }), "Correo inválido"],
    [withPatient({ email: `${"a".repeat(250)}@x.pe` }), "Correo inválido"],
    [withPatient({ documentType: "RUC" }), "El tipo de documento no es válido"],
    [
      withPatient({ documentNumber: "" }),
      "El número de documento no es válido",
    ],
    [
      withPatient({ documentNumber: "1".repeat(21) }),
      "El número de documento no es válido",
    ],
    [withPatient({ birthDate: "1990-02-30" }), "Revisa tu fecha de nacimiento"],
    [validBody({ clinicId: "no-es-ulid" }), BOOKING_OPTION_UNAVAILABLE],
    [validBody({ doctorUserId: 3 }), BOOKING_OPTION_UNAVAILABLE],
    [validBody({ date: "2026-02-30" }), SLOT_UNAVAILABLE],
    [validBody({ time: "24:00" }), SLOT_UNAVAILABLE],
    [validBody({ time: "9:00" }), SLOT_UNAVAILABLE],
    [null, "La solicitud no es válida."],
  ];
  for (const [body, message] of cases) {
    const flow = reserveFlow();
    const response = await flow.call(body);
    assert.equal(response.status, 400, message);
    assert.deepEqual(response.body, { message });
    assert.equal(flow.appointments.appointments.length, 0);
  }
});

test("una fecha de nacimiento posterior a hoy responde 400", async () => {
  const { status, body } = await reserveFlow().call(
    withPatient({ birthDate: "2026-12-15" }),
  );

  assert.equal(status, 400);
  assert.deepEqual(body, { message: "Revisa tu fecha de nacimiento" });
});

test("un teléfono que no existe para su país responde 400, y uno válido de Argentina se acepta y se guarda en formato E.164", async () => {
  const invalid = await reserveFlow().call(withPatient({ phone: "+51 123" }));
  assert.equal(invalid.status, 400);

  const flow = reserveFlow();
  const { status } = await flow.call(
    withPatient({ phone: "+54 9 11 2345-6789" }),
  );

  assert.equal(status, 201);
  const [ficha] = flow.appointments.patients.values();
  assert.equal(ficha.phone, "+5491123456789");
});

test("un médico que no atiende esa especialidad en la sede responde 404", async () => {
  const { status, body } = await reserveFlow().call(
    validBody({ specialty: "Dermatología" }),
  );

  assert.equal(status, 404);
  assert.deepEqual(body, { message: BOOKING_OPTION_UNAVAILABLE });
});

test("una sede que no existe responde 404", async () => {
  const { status } = await reserveFlow().call(
    validBody({ clinicId: "01M6MSQWFCK15Q3X04AQEQ0SC9" }),
  );

  assert.equal(status, 404);
});

test("un horario que no está entre los libres del médico responde 409", async () => {
  for (const slot of [
    { date: "2026-12-22", time: "09:00" },
    { date: "2026-12-21", time: "09:15" },
    { date: "2026-12-14", time: "09:00" },
    // Lunes, pero más de 366 días después de hoy: el portal no lo ofrece.
    { date: "2027-12-20", time: "09:00" },
  ]) {
    const { status, body } = await reserveFlow().call(validBody(slot));
    assert.equal(status, 409, JSON.stringify(slot));
    assert.deepEqual(body, { message: SLOT_UNAVAILABLE });
  }
});

test("un horario que otra reserva tomó antes responde 409", async () => {
  const flow = reserveFlow({ seesTakenSlots: false });
  await flow.call();

  const { status, body } = await flow.call(
    withPatient({ documentNumber: "87654321" }),
  );

  assert.equal(status, 409);
  assert.deepEqual(body, { message: SLOT_UNAVAILABLE });
  assert.equal(flow.appointments.appointments.length, 1);
  assert.equal(flow.emails.sent.length, 1);
});

test("con la cuenta en el tope de su plan, responde 409 con BOOKING_CLOSED y no crea nada", async () => {
  const flow = reserveFlow();
  flow.appointments.bookingsByMonth.set(`${ACCOUNT}#2026-12`, 10);

  const { status, body } = await flow.call();

  assert.equal(status, 409);
  assert.deepEqual(body, { message: BOOKING_CLOSED, code: "BOOKING_CLOSED" });
  assert.equal(flow.appointments.appointments.length, 0);
  assert.equal(flow.emails.sent.length, 0);
});

test("una cuenta en el plan Red reserva aunque haya pasado las 600 citas del mes", async () => {
  const flow = reserveFlow({ plan: "RED" });
  flow.appointments.bookingsByMonth.set(`${ACCOUNT}#2026-12`, 650);

  const { status } = await flow.call();

  assert.equal(status, 201);
});

test("si el correo falla, la cita queda creada y responde 201", async (context) => {
  context.mock.method(console, "error", () => {});
  const flow = reserveFlow();
  flow.emails.failOnSend = true;

  const { status } = await flow.call();

  assert.equal(status, 201);
  assert.equal(flow.appointments.appointments.length, 1);
});

test("si falla DynamoDB, responde 500 con su mensaje", async (context) => {
  context.mock.method(console, "error", () => {});
  const flow = reserveFlow();
  flow.directory.failOnRead = true;

  const { status, body } = await flow.call();

  assert.equal(status, 500);
  assert.deepEqual(body, { message: RESERVE_APPOINTMENT_FAILED });
});

test("el correo lleva el nombre y el apellido escritos, enmascarados", async () => {
  const flow = reserveFlow();

  await flow.call(withPatient({ name: "María José", lastName: "Ñique" }));

  assert.equal(flow.emails.sent[0].patientName, "Ma*** Jo** Ñi***");
});

test("un nombre con un link llega al correo enmascarado, sin el link", async () => {
  const flow = reserveFlow();

  await flow.call(
    withPatient({ name: "revisa tu pago en http://sitio.pe", lastName: "x" }),
  );

  assert.equal(
    flow.emails.sent[0].patientName,
    "re**** tu pa** en ht************* x",
  );
});

test("reservar con el link cerrado y un visitorId registra una reserva perdida; sin visitorId, no registra nada", async () => {
  const flow = reserveFlow();
  flow.appointments.bookingsByMonth.set(`${ACCOUNT}#2026-12`, 10);

  await flow.call();
  assert.equal(flow.missedBookings.recorded.length, 0);

  await flow.call(validBody({ visitorId: "visitante-0001-abcdef" }));
  assert.deepEqual(
    flow.missedBookings.recorded.map(({ accountId, clinicId }) => ({
      accountId,
      clinicId,
    })),
    [{ accountId: ACCOUNT, clinicId: SEDE }],
  );
});

test("si registrar la reserva perdida falla, reservar igual responde 409 con BOOKING_CLOSED", async (context) => {
  context.mock.method(console, "error", () => {});
  const flow = reserveFlow();
  flow.appointments.bookingsByMonth.set(`${ACCOUNT}#2026-12`, 10);
  flow.missedBookings.failOnRecord = true;

  const { status, body } = await flow.call(
    validBody({ visitorId: "visitante-0001-abcdef" }),
  );

  assert.equal(status, 409);
  assert.deepEqual(body, { message: BOOKING_CLOSED, code: "BOOKING_CLOSED" });
});

test("un visitorId mal formado no bloquea la reserva y, con el link cerrado, no registra nada", async () => {
  const open = reserveFlow();
  const { status } = await open.call(validBody({ visitorId: "corto" }));
  assert.equal(status, 201);

  const closed = reserveFlow();
  closed.appointments.bookingsByMonth.set(`${ACCOUNT}#2026-12`, 10);
  const { body } = await closed.call(validBody({ visitorId: "corto" }));
  assert.equal(body.code, "BOOKING_CLOSED");
  assert.equal(closed.missedBookings.recorded.length, 0);
});

test("ningún aviso lleva el nombre, el documento, el correo ni el teléfono del paciente", async () => {
  const flow = reserveFlow();
  flow.appointments.bookingsByMonth.set(`${ACCOUNT}#2026-12`, 7);

  await flow.call();

  assert.equal(flow.emails.capNotices.length, 1);
  const notice = JSON.stringify(flow.emails.capNotices[0]);
  for (const value of [
    "Lucía",
    "Torres",
    "12345678",
    "987 654 321",
    "lucia@example.com",
  ]) {
    assert.ok(!notice.includes(value), value);
  }
});

test("si mandar el aviso falla, la reserva responde 201 igual y el aviso no se reintenta con la reserva siguiente", async (context) => {
  context.mock.method(console, "error", () => {});
  const flow = reserveFlow();
  flow.appointments.bookingsByMonth.set(`${ACCOUNT}#2026-12`, 7);
  flow.emails.failOnCapNotice = true;

  const first = await flow.call();
  flow.emails.failOnCapNotice = false;
  const second = await flow.call(validBody({ time: "09:30" }));

  assert.equal(first.status, 201);
  assert.equal(second.status, 201);
  assert.equal(flow.emails.capNotices.length, 0);
});

test("el aviso del tope cuenta la reserva en el mes de Lima: el 31 de diciembre a las 22:30 es diciembre, aunque en UTC ya sea enero", async () => {
  // 31 de diciembre de 2026, 22:30 en Lima.
  const flow = reserveFlow({ now: new Date("2027-01-01T03:30:00.000Z") });
  flow.appointments.bookingsByMonth.set(`${ACCOUNT}#2026-12`, 7);

  const { status } = await flow.call(validBody({ date: "2027-01-04" }));

  assert.equal(status, 201);
  const [notice] = flow.emails.capNotices;
  assert.equal(notice.monthName, "diciembre");
  assert.equal(notice.renewsOn, "1 de enero");
});

test("al reservar en un plan de pago, el correo trae «Gestionar mi cita» con el link; en Gratis, no", async () => {
  for (const plan of ["CONSULTORIO", "CLINICA", "RED"] as const) {
    const flow = reserveFlow({ plan });

    await flow.call();

    const [created] = flow.appointments.appointments;
    const token = flow.emails.sent[0].accessToken;
    assert.ok(token, plan);
    // El link del correo abre la cita que guardó la reserva, y el secreto no
    // queda en la cita: sólo su hash.
    const opened = await new ManagedAppointments(
      flow.appointments,
      flow.plans,
    ).open(token, NOW);
    assert.equal(opened?.id, created.id, plan);
    assert.ok(created.accessSecretHash, plan);
    // Los avisos del link van al correo que se escribió, como la confirmación.
    assert.equal(created.contactEmail, "lucia@example.com", plan);
    assert.ok(!token.endsWith(created.accessSecretHash ?? ""), plan);
  }

  const free = reserveFlow({ plan: "FREE" });
  await free.call();
  assert.equal(free.emails.sent[0].accessToken, undefined);
  assert.equal(free.appointments.appointments[0].accessSecretHash, undefined);
  assert.equal(free.appointments.appointments[0].contactEmail, undefined);
});

test("al reservar en un plan de pago, la cita guarda el correo que se escribió; en Gratis, no", async () => {
  const paid = reserveFlow({ plan: "CONSULTORIO" });
  await paid.call(withPatient({ email: "lucia.reserva@example.com" }));
  assert.equal(
    paid.appointments.appointments[0].contactEmail,
    "lucia.reserva@example.com",
  );

  const free = reserveFlow({ plan: "FREE" });
  await free.call();
  assert.equal(free.appointments.appointments[0].contactEmail, undefined);
});
