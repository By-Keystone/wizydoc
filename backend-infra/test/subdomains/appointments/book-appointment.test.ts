import assert from "node:assert/strict";
import { test } from "node:test";
import {
  type BookAppointmentInput,
  BookAppointmentUseCase,
} from "../../../src/subdomains/appointments/application/book-appointment.usecase";
import {
  documentNumberSchema,
  type PatientData,
} from "../../../src/subdomains/appointments/domain/patient.entity";
import { InMemoryAppointments } from "../../fakes";

const ACCOUNT = "01M6MSQWFCK15Q3X04AQEQ0SA1";
const OTHER_ACCOUNT = "01M6MSQWFCK15Q3X04AQEQ0SA2";
const ORGANIZATION = "01M6MSQWFCK15Q3X04AQEQ0SB1";
const LARCO_SEDE = "01M6MSQWFCK15Q3X04AQEQ0SC1";
const MIRAFLORES_SEDE = "01M6MSQWFCK15Q3X04AQEQ0SC2";
const ANA = "01M6MSQWFCK15Q3X04AQEQ0SD1";
const BRUNO = "01M6MSQWFCK15Q3X04AQEQ0SD2";
// 9 de diciembre de 2026, 10:00 de Lima.
const NOW = new Date("2026-12-09T15:00:00.000Z");

const patient = (overrides: Partial<PatientData> = {}): PatientData => ({
  name: "Lucía",
  lastName: "Torres",
  document: { type: "DNI", number: documentNumberSchema.parse("12345678") },
  phone: "+51987654321",
  email: "lucia@example.com",
  birthDate: "1990-05-04",
  ...overrides,
});

const input = (
  overrides: Partial<BookAppointmentInput> = {},
): BookAppointmentInput => ({
  accountId: ACCOUNT,
  organizationId: ORGANIZATION,
  clinicId: LARCO_SEDE,
  doctorUserId: ANA,
  specialty: "Pediatría",
  wall: { date: "2026-12-15", time: "09:00" },
  patient: patient(),
  monthlyCap: 10,
  ...overrides,
});

const bookingFlow = (now = NOW) => {
  const appointments = new InMemoryAppointments();
  return {
    appointments,
    book: (overrides: Partial<BookAppointmentInput> = {}) =>
      new BookAppointmentUseCase(
        appointments,
        () => now,
        async () => {},
      ).execute(input(overrides)),
  };
};

test("reservar con un documento nuevo crea la ficha y una cita PENDING, con el mes de la reserva en hora de Lima", async () => {
  const flow = bookingFlow();

  const result = await flow.book();

  assert.equal(result.kind, "booked");
  const [created] = flow.appointments.appointments;
  const [ficha] = flow.appointments.patients.values();
  assert.equal(created.status, "PENDING");
  assert.equal(created.patientId, ficha.id);
  assert.equal(created.bookingMonth, "2026-12");
  assert.deepEqual(
    { name: ficha.name, document: ficha.document, accountId: ficha.accountId },
    {
      name: "Lucía",
      document: { type: "DNI", number: "12345678" },
      accountId: ACCOUNT,
    },
  );
});

test("reservar con un documento que ya existe en la cuenta usa esa ficha y no cambia sus datos", async () => {
  const flow = bookingFlow();
  await flow.book();

  await flow.book({
    wall: { date: "2026-12-16", time: "10:00" },
    patient: patient({
      name: "Otra persona",
      email: "otra@example.com",
      document: {
        type: "DNI",
        number: documentNumberSchema.parse("12.345.678"),
      },
    }),
  });

  assert.equal(flow.appointments.patients.size, 1);
  const [ficha] = flow.appointments.patients.values();
  assert.equal(ficha.name, "Lucía");
  assert.equal(ficha.email, "lucia@example.com");
  const [first, second] = flow.appointments.appointments;
  assert.equal(second.patientId, first.patientId);
});

test("el mismo documento en otra cuenta crea otra ficha", async () => {
  const flow = bookingFlow();
  await flow.book();

  const result = await flow.book({
    accountId: OTHER_ACCOUNT,
    wall: { date: "2026-12-16", time: "10:00" },
  });

  assert.equal(result.kind, "booked");
  assert.equal(flow.appointments.patients.size, 2);
});

test("reservar un horario que el médico ya tiene tomado en esa sede no crea nada y responde «horario tomado»", async () => {
  const flow = bookingFlow();
  await flow.book();

  const result = await flow.book({
    patient: patient({
      document: { type: "DNI", number: documentNumberSchema.parse("87654321") },
    }),
  });

  assert.deepEqual(result, { kind: "slot-taken" });
  assert.equal(flow.appointments.appointments.length, 1);
  assert.equal(flow.appointments.patients.size, 1);
});

test("el mismo horario con otro médico, o con el mismo médico en otra sede, sí se puede reservar", async () => {
  const flow = bookingFlow();
  await flow.book();

  const otherDoctor = await flow.book({ doctorUserId: BRUNO });
  const otherClinic = await flow.book({ clinicId: MIRAFLORES_SEDE });

  assert.equal(otherDoctor.kind, "booked");
  assert.equal(otherClinic.kind, "booked");
});

test("reservar cuando el mes de la cuenta llegó al tope no crea nada y responde «tope alcanzado»", async () => {
  const flow = bookingFlow();
  await flow.book({ monthlyCap: 1 });

  const result = await flow.book({
    monthlyCap: 1,
    wall: { date: "2026-12-16", time: "10:00" },
  });

  assert.deepEqual(result, { kind: "cap-reached" });
  assert.equal(flow.appointments.appointments.length, 1);
});

test("con un plan sin tope, reservar siempre suma al mes", async () => {
  const flow = bookingFlow();
  for (const time of ["09:00", "09:30", "10:00"]) {
    await flow.book({
      monthlyCap: null,
      wall: { date: "2026-12-15", time },
    });
  }

  assert.equal(flow.appointments.bookingsByMonth.get(`${ACCOUNT}#2026-12`), 3);
});

test("una reserva hecha el último día del mes a las 23:30 de Lima cuenta en ese mes, aunque en UTC ya sea el mes siguiente", async () => {
  const flow = bookingFlow(new Date("2027-01-01T04:30:00.000Z"));

  await flow.book({ wall: { date: "2027-01-05", time: "09:00" } });

  const [created] = flow.appointments.appointments;
  assert.equal(created.bookingMonth, "2026-12");
});

test("la cita guarda la fecha y la hora de pared de la sede y el instante que les corresponde en America/Lima", async () => {
  const flow = bookingFlow();

  await flow.book({ wall: { date: "2026-12-15", time: "09:00" } });

  const [created] = flow.appointments.appointments;
  assert.deepEqual(created.wall, { date: "2026-12-15", time: "09:00" });
  assert.equal(created.scheduledAt.toISOString(), "2026-12-15T14:00:00.000Z");
});

test("un choque con otra reserva simultánea se reintenta, hasta dos veces", async () => {
  const flow = bookingFlow();
  flow.appointments.pendingConflicts = 2;

  const result = await flow.book();

  assert.equal(result.kind, "booked");
});

test("tres choques seguidos son un error, no un horario tomado", async () => {
  const flow = bookingFlow();
  flow.appointments.pendingConflicts = 3;

  await assert.rejects(flow.book());
  assert.equal(flow.appointments.appointments.length, 0);
});

test("una hora de pared que no existe no se reserva: el 30 de febrero no es el 2 de marzo", async () => {
  const flow = bookingFlow();

  await assert.rejects(
    flow.book({ wall: { date: "2027-02-30", time: "09:00" } }),
  );
  assert.equal(flow.appointments.appointments.length, 0);
});

test("un número de documento de más de 20 caracteres no es válido", () => {
  assert.equal(documentNumberSchema.safeParse("1".repeat(21)).success, false);
});
