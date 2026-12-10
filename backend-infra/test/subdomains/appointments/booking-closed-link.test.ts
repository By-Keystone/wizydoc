import assert from "node:assert/strict";
import { test } from "node:test";
import { BookingLink } from "../../../src/subdomains/appointments/application/booking-link";
import { GetBookingClinicUseCase } from "../../../src/subdomains/appointments/application/get-booking-clinic.usecase";
import { GetBookingStatusUseCase } from "../../../src/subdomains/appointments/application/get-booking-status.usecase";
import { MissedBookingRecorder } from "../../../src/subdomains/appointments/application/missed-booking-recorder";
import { RecordMissedBookingUseCase } from "../../../src/subdomains/appointments/application/record-missed-booking.usecase";
import type { AccountPlan } from "../../../src/subdomains/appointments/domain/monthly-cap";
import { handleGetBookingStatus } from "../../../src/subdomains/appointments/handlers/get-booking-status.http";
import { CLINIC_NOT_FOUND } from "../../../src/subdomains/appointments/handlers/http-messages";
import { handleRecordMissedBooking } from "../../../src/subdomains/appointments/handlers/record-missed-booking.http";
import {
  InMemoryAccountPlans,
  InMemoryAppointments,
  InMemoryBookingDirectory,
  InMemoryMissedBookings,
} from "../../fakes";

const ACCOUNT = "01M6MSQWFCK15Q3X04AQEQ0SA1";
const ORGANIZATION = "01M6MSQWFCK15Q3X04AQEQ0SB1";
const SEDE = "01M6MSQWFCK15Q3X04AQEQ0SC1";
const OTRA_SEDE = "01M6MSQWFCK15Q3X04AQEQ0SC2";
const ANA = "01M6MSQWFCK15Q3X04AQEQ0SD1";
// Lunes 14 de diciembre de 2026, 10:10 de Lima.
const NOW = new Date("2026-12-14T15:10:00.000Z");
const CONTACT = "+51 987 654 321";
const VISITOR = "visitante-0001-abcdef";
const OTHER_VISITOR = "visitante-0002-abcdef";

const closedLinkFlow = ({
  plan = "FREE" as AccountPlan,
  bookedThisMonth = 0,
  withDoctor = true,
} = {}) => {
  const directory = new InMemoryBookingDirectory();
  for (const clinicId of [SEDE, OTRA_SEDE]) {
    directory.clinics.set(clinicId, {
      id: clinicId,
      name: "Sede",
      address: "Av. Larco 123",
      accountId: ACCOUNT,
      organizationId: ORGANIZATION,
      patientContact: CONTACT,
    });
    if (withDoctor) {
      directory.doctorMemberships.set(clinicId, [
        { userId: ANA, specialties: ["Pediatría"] },
      ]);
      directory.schedules.set(`${clinicId}#${ANA}`, [
        { dayOfWeek: 1, startTime: "09:00", endTime: "13:00" },
      ]);
    }
  }
  directory.names.set(ANA, {
    givenName: "Ana",
    familyName: "Pérez",
    treatment: "DRA",
  });
  const appointments = new InMemoryAppointments();
  appointments.bookingsByMonth.set(`${ACCOUNT}#2026-12`, bookedThisMonth);
  const plans = new InMemoryAccountPlans();
  plans.plans.set(ACCOUNT, plan);
  const missedBookings = new InMemoryMissedBookings();
  const bookingLink = new BookingLink(plans, appointments, () => NOW);
  const event = (clinicId: string, body: unknown = null) => ({
    body: body === null ? null : JSON.stringify(body),
    headers: {},
    pathParameters: { clinicId },
    queryStringParameters: null,
  });
  return {
    appointments,
    missedBookings,
    status: async (clinicId = SEDE) => {
      const response = await handleGetBookingStatus(event(clinicId), {
        getBookingStatus: new GetBookingStatusUseCase(directory, bookingLink),
      });
      return { status: response.statusCode, body: JSON.parse(response.body) };
    },
    missed: async (
      clinicId = SEDE,
      body: unknown = { visitorId: VISITOR },
      now = NOW,
    ) => {
      const response = await handleRecordMissedBooking(event(clinicId, body), {
        recordMissedBooking: new RecordMissedBookingUseCase(
          directory,
          new GetBookingClinicUseCase(directory),
          bookingLink,
          new MissedBookingRecorder(missedBookings, () => now),
        ),
      });
      return {
        status: response.statusCode,
        body: response.body ? JSON.parse(response.body) : undefined,
      };
    },
  };
};

test("con la cuenta por debajo de su tope, acepta reservas y no devuelve el contacto", async () => {
  const { status, body } = await closedLinkFlow({
    bookedThisMonth: 9,
  }).status();

  assert.equal(status, 200);
  assert.deepEqual(body, { isAcceptingBookings: true, patientContact: null });
});

test("con la cuenta en su tope, no acepta reservas y devuelve el contacto de la sede", async () => {
  const { body } = await closedLinkFlow({ bookedThisMonth: 10 }).status();

  assert.deepEqual(body, {
    isAcceptingBookings: false,
    patientContact: CONTACT,
  });
});

test("una sede de una cuenta en el tope tampoco acepta reservas, aunque las reservas del mes se hayan hecho en otra sede", async () => {
  // El número del mes es de la cuenta: no sabe en qué sede se reservó.
  const { body } = await closedLinkFlow({ bookedThisMonth: 10 }).status(
    OTRA_SEDE,
  );

  assert.equal(body.isAcceptingBookings, false);
});

test("una cuenta en el plan Red siempre acepta reservas", async () => {
  const { body } = await closedLinkFlow({
    plan: "RED",
    bookedThisMonth: 5000,
  }).status();

  assert.equal(body.isAcceptingBookings, true);
});

test("el tope que cuenta es el del mes de Lima en curso: las reservas del mes anterior no cierran el link", async () => {
  const flow = closedLinkFlow();
  flow.appointments.bookingsByMonth.set(`${ACCOUNT}#2026-11`, 10);

  const { body } = await flow.status();

  assert.equal(body.isAcceptingBookings, true);
});

test("una sede que no existe responde 404", async (context) => {
  const flow = closedLinkFlow();
  const missing = "01M6MSQWFCK15Q3X04AQEQ0SC9";

  for (const [route, call] of [
    ["status", flow.status],
    ["missed-bookings", flow.missed],
  ] as const) {
    await context.test(route, async () => {
      const response = await call(missing);
      assert.equal(response.status, 404);
      assert.deepEqual(response.body, { message: CLINIC_NOT_FOUND });
    });
  }
});

test("con el link cerrado y un médico que recibe reservas, registra una reserva perdida y responde 204", async () => {
  const flow = closedLinkFlow({ bookedThisMonth: 10 });

  const { status } = await flow.missed();

  assert.equal(status, 204);
  assert.equal(flow.missedBookings.recorded.length, 1);
});

test("con el link abierto, no registra nada y responde 204", async () => {
  const flow = closedLinkFlow({ bookedThisMonth: 9 });

  const { status } = await flow.missed();

  assert.equal(status, 204);
  assert.equal(flow.missedBookings.recorded.length, 0);
});

test("sin médicos que reciban reservas en la sede, no registra nada y responde 204", async () => {
  const flow = closedLinkFlow({ bookedThisMonth: 10, withDoctor: false });

  const { status } = await flow.missed();

  assert.equal(status, 204);
  assert.equal(flow.missedBookings.recorded.length, 0);
});

test("el mismo visitante vuelve el mismo día y no suma otra reserva perdida; al día siguiente sí suma", async () => {
  const flow = closedLinkFlow({ bookedThisMonth: 10 });

  await flow.missed();
  await flow.missed();
  // Martes 15, 09:00 de Lima.
  await flow.missed(
    SEDE,
    { visitorId: VISITOR },
    new Date("2026-12-15T14:00:00.000Z"),
  );

  assert.equal(flow.missedBookings.recorded.length, 2);
});

test("dos visitantes distintos el mismo día suman dos", async () => {
  const flow = closedLinkFlow({ bookedThisMonth: 10 });

  await flow.missed(SEDE, { visitorId: VISITOR });
  await flow.missed(SEDE, { visitorId: OTHER_VISITOR });

  assert.equal(flow.missedBookings.recorded.length, 2);
});

test("con 500 reservas perdidas ese día en la sede, no registra la 501 y responde 204; otra sede de la misma cuenta sí registra la suya", async () => {
  const flow = closedLinkFlow({ bookedThisMonth: 10 });
  for (let visit = 0; visit < 500; visit++) {
    flow.missedBookings.recorded.push({
      accountId: ACCOUNT,
      clinicId: SEDE,
      at: NOW,
      visitorId: `visitante-previo-${String(visit).padStart(4, "0")}`,
    });
  }

  const blocked = await flow.missed();
  const other = await flow.missed(OTRA_SEDE);

  assert.equal(blocked.status, 204);
  assert.equal(other.status, 204);
  assert.equal(
    flow.missedBookings.recorded.filter(({ clinicId }) => clinicId === SEDE)
      .length,
    500,
  );
  assert.equal(
    flow.missedBookings.recorded.filter(
      ({ clinicId }) => clinicId === OTRA_SEDE,
    ).length,
    1,
  );
});

test("sin visitorId, o con uno que no cumple su forma, responde 400", async () => {
  const flow = closedLinkFlow({ bookedThisMonth: 10 });

  for (const body of [
    {},
    { visitorId: "corto" },
    { visitorId: "con espacios y más" },
  ]) {
    const { status, body: response } = await flow.missed(SEDE, body);
    assert.equal(status, 400, JSON.stringify(body));
    assert.deepEqual(response, { message: "La solicitud no es válida." });
  }
  assert.equal(flow.missedBookings.recorded.length, 0);
});
