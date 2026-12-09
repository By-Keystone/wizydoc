import assert from "node:assert/strict";
import { test } from "node:test";
import { GetDoctorSlotsUseCase } from "../../../src/subdomains/appointments/application/get-doctor-slots.usecase";
import {
  type AppointmentStatus,
  createAppointment,
} from "../../../src/subdomains/appointments/domain/appointment.entity";
import { handleGetDoctorSlots } from "../../../src/subdomains/appointments/handlers/get-doctor-slots.http";
import {
  CLINIC_NOT_FOUND,
  DOCTOR_SLOTS_FAILED,
} from "../../../src/subdomains/appointments/handlers/http-messages";
import { InMemoryAppointments, InMemoryBookingDirectory } from "../../fakes";

const SEDE = "01M6MSQWFCK15Q3X04AQEQ0SC1";
const OTRA_SEDE = "01M6MSQWFCK15Q3X04AQEQ0SC2";
const ANA = "01M6MSQWFCK15Q3X04AQEQ0SD1";
const PACIENTE = "01M6MSQWFCK15Q3X04AQEQ0SP1";
// Lunes 14 de diciembre de 2026, 10:10 de Lima.
const NOW = new Date("2026-12-14T15:10:00.000Z");
const MONDAY_MORNING = [
  "09:00",
  "09:30",
  "10:00",
  "10:30",
  "11:00",
  "11:30",
  "12:00",
  "12:30",
];

const slotsFlow = ({ bookable = true } = {}) => {
  const directory = new InMemoryBookingDirectory();
  const appointments = new InMemoryAppointments();
  for (const clinicId of [SEDE, OTRA_SEDE]) {
    directory.clinics.set(clinicId, {
      id: clinicId,
      name: "Sede",
      address: "Av. Larco 123",
      accountId: "01M6MSQWFCK15Q3X04AQEQ0SA1",
      organizationId: "01M6MSQWFCK15Q3X04AQEQ0SB1",
      patientContact: null,
    });
    directory.doctorMemberships.set(clinicId, [
      { userId: ANA, specialties: bookable ? ["Pediatría"] : [] },
    ]);
    directory.names.set(ANA, {
      givenName: "Ana",
      familyName: "Pérez",
      treatment: "DRA",
    });
    directory.schedules.set(`${clinicId}#${ANA}`, [
      { dayOfWeek: 1, startTime: "09:00", endTime: "13:00" },
    ]);
  }
  return {
    directory,
    appointments,
    citaEn: (
      date: string,
      time: string,
      status: AppointmentStatus = "PENDING",
      clinicId = SEDE,
    ) => {
      appointments.appointments.push({
        ...createAppointment(
          {
            accountId: "01M6MSQWFCK15Q3X04AQEQ0SA1",
            organizationId: "01M6MSQWFCK15Q3X04AQEQ0SB1",
            clinicId,
            doctorUserId: ANA,
            patientId: PACIENTE,
            specialty: "Pediatría",
            wall: { date, time },
          },
          NOW,
        ),
        status,
      });
    },
    call: async (
      query: Record<string, string>,
      { clinicId = SEDE, doctorUserId = ANA } = {},
    ) => {
      const response = await handleGetDoctorSlots(
        {
          body: null,
          headers: {},
          pathParameters: { clinicId, doctorUserId },
          queryStringParameters: query,
        },
        {
          getDoctorSlots: new GetDoctorSlotsUseCase(
            directory,
            appointments,
            () => NOW,
          ),
        },
      );
      return { status: response.statusCode, body: JSON.parse(response.body) };
    },
  };
};

test("devuelve los bloques de 30 minutos del horario del médico para cada día del rango", async () => {
  const { status, body } = await slotsFlow().call({
    from: "2026-12-21",
    to: "2026-12-22",
  });

  assert.equal(status, 200);
  assert.deepEqual(body, {
    durationMinutes: 30,
    days: { "2026-12-21": MONDAY_MORNING, "2026-12-22": [] },
  });
});

test("un bloque tomado por una cita PENDING no aparece", async () => {
  const flow = slotsFlow();
  flow.citaEn("2026-12-21", "09:30");

  const { body } = await flow.call({ from: "2026-12-21", to: "2026-12-21" });

  assert.equal(body.days["2026-12-21"].includes("09:30"), false);
  assert.equal(body.days["2026-12-21"].length, MONDAY_MORNING.length - 1);
});

test("un bloque de una cita CANCELLED sí aparece", async () => {
  const flow = slotsFlow();
  flow.citaEn("2026-12-21", "09:30", "CANCELLED");

  const { body } = await flow.call({ from: "2026-12-21", to: "2026-12-21" });

  assert.deepEqual(body.days["2026-12-21"], MONDAY_MORNING);
});

test("una cita del mismo médico en otra sede no quita el bloque", async () => {
  const flow = slotsFlow();
  flow.citaEn("2026-12-21", "09:30", "PENDING", OTRA_SEDE);

  const { body } = await flow.call({ from: "2026-12-21", to: "2026-12-21" });

  assert.deepEqual(body.days["2026-12-21"], MONDAY_MORNING);
});

test("los días anteriores a hoy vienen vacíos, y hoy no incluye los bloques que ya empezaron", async () => {
  const { body } = await slotsFlow().call({
    from: "2026-12-07",
    to: "2026-12-14",
  });

  assert.deepEqual(body.days["2026-12-07"], []);
  assert.deepEqual(body.days["2026-12-14"], [
    "10:30",
    "11:00",
    "11:30",
    "12:00",
    "12:30",
  ]);
});

test("un médico que no recibe reservas en la sede responde todos los días vacíos", async () => {
  const withoutSpecialty = await slotsFlow({ bookable: false }).call({
    from: "2026-12-21",
    to: "2026-12-22",
  });
  const otherDoctor = await slotsFlow().call(
    { from: "2026-12-21", to: "2026-12-22" },
    { doctorUserId: "01M6MSQWFCK15Q3X04AQEQ0SD9" },
  );

  for (const { status, body } of [withoutSpecialty, otherDoctor]) {
    assert.equal(status, 200);
    assert.deepEqual(body.days, { "2026-12-21": [], "2026-12-22": [] });
  }
});

test("un rango de más de 31 días, con from posterior a to, que empieza más de 7 días atrás o termina más de 366 días adelante responde 400 con su regla", async () => {
  const cases: [Record<string, string>, string][] = [
    [
      { from: "2026-12-14", to: "2027-01-14" },
      "El rango no puede superar 31 días",
    ],
    [
      { from: "2026-12-20", to: "2026-12-19" },
      "La fecha inicial no puede ser posterior a la final",
    ],
    [
      { from: "2026-12-06", to: "2026-12-10" },
      "La fecha inicial no puede ser de hace más de 7 días",
    ],
    [
      { from: "2027-12-15", to: "2027-12-16" },
      "La fecha final no puede superar 366 días desde hoy",
    ],
    [
      { from: "2026-02-30", to: "2026-03-01" },
      "La fecha debe ser válida y tener formato AAAA-MM-DD",
    ],
  ];
  for (const [query, message] of cases) {
    const { status, body } = await slotsFlow().call(query);
    assert.equal(status, 400, JSON.stringify(query));
    assert.deepEqual(body, { message });
  }
});

test("un rango que cruza el fin de mes devuelve los días de los dos meses, en hora de Lima", async () => {
  const flow = slotsFlow();
  // 23:30 de Lima del 31 de diciembre ya es 1 de enero en UTC.
  flow.directory.schedules.set(`${SEDE}#${ANA}`, [
    { dayOfWeek: 4, startTime: "23:00", endTime: "23:59" },
  ]);
  flow.citaEn("2026-12-31", "23:00");

  const { body } = await flow.call({ from: "2026-12-30", to: "2027-01-02" });

  assert.deepEqual(body.days, {
    "2026-12-30": [],
    "2026-12-31": [],
    "2027-01-01": [],
    "2027-01-02": [],
  });
  // Sin la cita, el bloque de las 23:00 del 31 está libre: la cita lo quitó
  // aunque su instante sea del 1 de enero en UTC.
  const freeFlow = slotsFlow();
  freeFlow.directory.schedules.set(`${SEDE}#${ANA}`, [
    { dayOfWeek: 4, startTime: "23:00", endTime: "23:59" },
  ]);
  const free = await freeFlow.call({ from: "2026-12-30", to: "2027-01-02" });
  assert.deepEqual(free.body.days, {
    "2026-12-30": [],
    "2026-12-31": ["23:00"],
    "2027-01-01": [],
    "2027-01-02": [],
  });
});

test("una sede que no existe responde 404", async () => {
  const { status, body } = await slotsFlow().call(
    { from: "2026-12-21", to: "2026-12-21" },
    { clinicId: "01M6MSQWFCK15Q3X04AQEQ0SC9" },
  );

  assert.equal(status, 404);
  assert.deepEqual(body, { message: CLINIC_NOT_FOUND });
});

test("un médico sin nombre guardado tampoco recibe reservas: todos los días vacíos, como en la lista de médicos", async () => {
  const flow = slotsFlow();
  flow.directory.names.delete(ANA);

  const { body } = await flow.call({ from: "2026-12-21", to: "2026-12-21" });

  assert.deepEqual(body.days, { "2026-12-21": [] });
});

test("si falla la lectura, responde 500 con su mensaje", async (context) => {
  context.mock.method(console, "error", () => {});
  const flow = slotsFlow();
  flow.directory.failOnRead = true;

  const { status, body } = await flow.call({
    from: "2026-12-21",
    to: "2026-12-21",
  });

  assert.equal(status, 500);
  assert.deepEqual(body, { message: DOCTOR_SLOTS_FAILED });
});
