import assert from "node:assert/strict";
import { test } from "node:test";
import { GetDoctorSlotsUseCase } from "../../../src/subdomains/appointments/application/get-doctor-slots.usecase";
import { GetRescheduleSlotsUseCase } from "../../../src/subdomains/appointments/application/get-reschedule-slots.usecase";
import { ManagedAppointments } from "../../../src/subdomains/appointments/application/managed-appointment";
import { createAppointment } from "../../../src/subdomains/appointments/domain/appointment.entity";
import {
  accessTokenOf,
  createAccessSecret,
} from "../../../src/subdomains/appointments/domain/appointment-access";
import {
  handleHasRescheduleSlots,
  handleRescheduleSlots,
} from "../../../src/subdomains/appointments/handlers/reschedule-slots.http";
import {
  InMemoryAccountPlans,
  InMemoryAppointments,
  InMemoryBookingDirectory,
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
const EVERY_DAY = [0, 1, 2, 3, 4, 5, 6].map((dayOfWeek) => ({
  dayOfWeek,
  startTime: "09:00",
  endTime: "11:00",
}));

const setup = ({ schedule = EVERY_DAY } = {}) => {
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
    },
    new Date("2026-12-14T15:10:00.000Z"),
  );
  const appointments = new InMemoryAppointments();
  appointments.appointments.push(appointment);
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
  directory.schedules.set(`${SEDE}#${ANA}`, schedule);
  const token = accessTokenOf(appointment.id, access.secret);
  const dependencies = (now: Date) => ({
    rescheduleSlots: new GetRescheduleSlotsUseCase(
      new ManagedAppointments(appointments, plans),
      new GetDoctorSlotsUseCase(directory, appointments, () => now),
      () => now,
    ),
  });
  const slots = async (body: Record<string, unknown>, now = NOW) => {
    const response = await handleRescheduleSlots(
      { body: JSON.stringify({ token, ...body }), headers: {} },
      dependencies(now),
    );
    return { status: response.statusCode, body: JSON.parse(response.body) };
  };
  const hasSlots = async (now = NOW, linkToken = token) => {
    const response = await handleHasRescheduleSlots(
      { body: JSON.stringify({ token: linkToken }), headers: {} },
      dependencies(now),
    );
    return { status: response.statusCode, body: JSON.parse(response.body) };
  };
  return { appointment, appointments, slots, hasSlots };
};

test("slots devuelve los horarios libres del médico sin los de menos de 12 horas", async () => {
  const flow = setup();

  const { status, body } = await flow.slots({
    from: "2026-12-20",
    to: "2026-12-21",
  });

  assert.equal(status, 200);
  assert.deepEqual(body, {
    durationMinutes: 30,
    days: {
      // Hoy, de 9:00 a 11:00: todo a menos de 12 horas.
      "2026-12-20": [],
      // Mañana sin las 9:00, que es la cita misma.
      "2026-12-21": ["09:30", "10:00", "10:30"],
    },
  });
});

test("slots con un rango inválido responde 400 con el mensaje del portal", async () => {
  const flow = setup();

  const { status, body } = await flow.slots({
    from: "2026-12-22",
    to: "2026-12-21",
  });

  assert.equal(status, 400);
  assert.deepEqual(body, {
    message: "La fecha inicial no puede ser posterior a la final",
  });
});

test("has-slots dice si queda alguno", async () => {
  assert.deepEqual((await setup().hasSlots()).body, { hasSlots: true });
  assert.deepEqual((await setup({ schedule: [] }).hasSlots()).body, {
    hasSlots: false,
  });
});

test("has-slots busca más allá de los primeros 31 días", async () => {
  // Sólo atiende los sábados de 9:00 a 9:30, y los cuatro de los primeros 31
  // días ya están tomados: el primero libre es el 23 de enero.
  const flow = setup({
    schedule: [{ dayOfWeek: 6, startTime: "09:00", endTime: "09:30" }],
  });
  for (const date of ["2026-12-26", "2027-01-02", "2027-01-09", "2027-01-16"]) {
    flow.appointments.appointments.push(
      createAppointment(
        { ...flow.appointment, wall: { date, time: "09:00" } },
        NOW,
      ),
    );
  }
  const firstWindow = await flow.slots({
    from: "2026-12-20",
    to: "2027-01-19",
  });
  assert.deepEqual(Object.values(firstWindow.body.days).flat(), []);

  assert.deepEqual((await flow.hasSlots()).body, { hasSlots: true });
});

test("las dos responden 409 si la cita ya no se puede reprogramar", async () => {
  const range = { from: "2026-12-21", to: "2026-12-22" };

  const late = setup();
  const limit = setup();
  limit.appointment.rescheduleCount = 1;
  const cancelled = setup();
  cancelled.appointment.status = "CANCELLED";

  const cases = [
    [late, LATE, "RESCHEDULE_NOT_ALLOWED", /menos de 12 horas/],
    [limit, NOW, "RESCHEDULE_NOT_ALLOWED", /ya se reprogramó una vez/],
    [cancelled, NOW, "APPOINTMENT_CHANGED", /Tu cita cambió/],
  ] as const;
  for (const [flow, now, code, message] of cases) {
    for (const response of [
      await flow.slots(range, now),
      await flow.hasSlots(now),
    ]) {
      assert.equal(response.status, 409, code);
      assert.equal(response.body.code, code);
      assert.match(response.body.message, message);
    }
  }
});

test("con un link que no sirve, las dos responden 404", async () => {
  const flow = setup();
  const invented = accessTokenOf(
    flow.appointment.id,
    createAccessSecret().secret,
  );

  for (const response of [
    await flow.slots({ token: invented, from: "2026-12-21", to: "2026-12-22" }),
    await flow.hasSlots(NOW, invented),
  ]) {
    assert.equal(response.status, 404);
    assert.equal(response.body.code, "NOT_FOUND");
  }
});
