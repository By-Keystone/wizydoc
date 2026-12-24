import assert from "node:assert/strict";
import { test } from "node:test";
import { AuthorizeRequestUseCase } from "../../../src/authorization/application/authorize-request.usecase";
import type { Membership } from "../../../src/authorization/domain/membership.entity";
import { GetBookingUsageUseCase } from "../../../src/subdomains/appointments/application/get-booking-usage.usecase";
import {
  type AccountPlan,
  renewalDayOf,
} from "../../../src/subdomains/appointments/domain/monthly-cap";
import { handleGetBookingUsage } from "../../../src/subdomains/appointments/handlers/get-booking-usage.http";
import {
  buildUser,
  InMemoryAccountPlans,
  InMemoryAppointments,
  InMemoryBookingDirectory,
  InMemoryClinicOrganizations,
  InMemoryMissedBookings,
  InMemoryUsers,
  privateEvent,
  readDeclaredPolicy,
} from "../../fakes";

// Los criterios de docs/spec/clinic-booking-usage/spec.md.

const declaredPolicy = readDeclaredPolicy("GetBookingUsageFunction");
const user = buildUser();
const ACCOUNT = user.accountId;
const OTHER_ACCOUNT = "01M6MSQWFCK15Q3X04AQEQ0SA9";
const ORG = "01M6MSQWFCK15Q3X04AQEQ0SB1";
const SEDE = "01M6MSQWFCK15Q3X04AQEQ0SC1";
const OTRA_SEDE = "01M6MSQWFCK15Q3X04AQEQ0SC2";
// Lunes 14 de diciembre de 2026, 10:00 de Lima.
const NOW = new Date("2026-12-14T15:00:00.000Z");

const membershipIn = (
  resourceId: string,
  role: Membership["role"],
  resourceType: Membership["resourceType"] = "CLINIC",
): Membership => ({ resourceId, resourceType, accountId: ACCOUNT, role });

const usageFlow = ({
  memberships = [membershipIn(SEDE, "ADMIN")],
  plan = "FREE" as AccountPlan | null,
  now = NOW,
}: {
  memberships?: Membership[];
  plan?: AccountPlan | null;
  now?: Date;
} = {}) => {
  const users = new InMemoryUsers([user]);
  users.memberships.set(user.id, memberships);
  const organizations = new InMemoryClinicOrganizations();
  organizations.organizationIds.set(SEDE, ORG);
  const plans = new InMemoryAccountPlans();
  if (plan) plans.plans.set(ACCOUNT, plan);
  const appointments = new InMemoryAppointments();
  const missedBookings = new InMemoryMissedBookings();
  const directory = new InMemoryBookingDirectory();
  const missed = (clinicId: string, at: Date, accountId = ACCOUNT) =>
    missedBookings.recorded.push({
      accountId,
      clinicId,
      at,
      visitorId: `visitante-${missedBookings.recorded.length}-abcdefgh`,
    });
  return {
    appointments,
    missedBookings,
    directory,
    missed,
    call: async () => {
      const response = await handleGetBookingUsage(
        privateEvent({ resourceId: SEDE }),
        {
          authorizeRequest: new AuthorizeRequestUseCase(
            users,
            organizations,
            declaredPolicy,
          ),
          getBookingUsage: new GetBookingUsageUseCase(
            plans,
            appointments,
            missedBookings,
            directory,
            () => now,
          ),
        },
      );
      return { status: response.statusCode, body: JSON.parse(response.body) };
    },
  };
};

test("el administrador de la sede recibe el plan, el tope, el mes de Lima, el 1 del mes siguiente, las reservas del mes, las reservas perdidas del mes y el plan siguiente de su cuenta", async () => {
  const flow = usageFlow();
  flow.appointments.bookingsByMonth.set(`${ACCOUNT}#2026-12`, 8);
  flow.missed(SEDE, NOW);
  flow.missed(SEDE, NOW);
  flow.missed(SEDE, NOW);

  const { status, body } = await flow.call();

  assert.equal(status, 200);
  assert.deepEqual(body, {
    plan: "FREE",
    monthlyCap: 10,
    month: "2026-12",
    renewsOn: "2027-01-01",
    bookedThisMonth: 8,
    missedThisMonth: 3,
    nextPlan: { plan: "CONSULTORIO", monthlyCap: 150 },
    patientContact: null,
  });
});

test("el administrador de la organización también lo recibe", async () => {
  const flow = usageFlow({
    memberships: [membershipIn(ORG, "ADMIN", "ORGANIZATION")],
  });

  const { status, body } = await flow.call();

  assert.equal(status, 200);
  assert.equal(body.plan, "FREE");
});

test("un miembro de la sede sin rol ADMIN recibe 403", async () => {
  const { status } = await usageFlow({
    memberships: [membershipIn(SEDE, "DOCTOR")],
  }).call();

  assert.equal(status, 403);
});

test("quien no es miembro de la sede recibe 404", async () => {
  const { status } = await usageFlow({
    memberships: [membershipIn(OTRA_SEDE, "ADMIN")],
  }).call();

  assert.equal(status, 404);
});

test("las reservas y las reservas perdidas son las de toda la cuenta: suman las de todas sus sedes", async () => {
  const flow = usageFlow();
  // Las reservas salen del contador del mes, que es de la cuenta: reservar
  // en cualquier sede lo sube (booking-reserve, «reservas del mes»).
  flow.appointments.bookingsByMonth.set(`${ACCOUNT}#2026-12`, 5);
  flow.missed(SEDE, NOW);
  flow.missed(OTRA_SEDE, NOW);

  const { body } = await flow.call();

  assert.equal(body.bookedThisMonth, 5);
  assert.equal(body.missedThisMonth, 2);
});

test("las reservas perdidas de otra cuenta, o de otro mes, no se cuentan", async () => {
  const flow = usageFlow();
  flow.missed(SEDE, NOW, OTHER_ACCOUNT);
  flow.missed(SEDE, new Date("2026-11-30T15:00:00.000Z"));
  flow.missed(SEDE, NOW);

  const { body } = await flow.call();

  assert.equal(body.missedThisMonth, 1);
});

test("un mes sin reservas ni reservas perdidas responde cero y cero", async () => {
  const { body } = await usageFlow().call();

  assert.equal(body.bookedThisMonth, 0);
  assert.equal(body.missedThisMonth, 0);
});

test("el mes es el de Lima: el 31 de diciembre a las 22:30 de Lima responde diciembre, aunque en UTC ya sea enero", async () => {
  const { body } = await usageFlow({
    now: new Date("2027-01-01T03:30:00.000Z"),
  }).call();

  assert.equal(body.month, "2026-12");
  assert.equal(body.renewsOn, "2027-01-01");
});

test("en Red, monthlyCap y nextPlan son null; en Clínica, nextPlan es Red con monthlyCap null", async () => {
  const red = await usageFlow({ plan: "RED" }).call();
  const clinica = await usageFlow({ plan: "CLINICA" }).call();

  assert.equal(red.body.monthlyCap, null);
  assert.equal(red.body.nextPlan, null);
  assert.deepEqual(clinica.body.nextPlan, { plan: "RED", monthlyCap: null });
});

// Desde docs/spec/clinic-patient-contact, el número de la sede.
test("patientContact es el número de la sede, o null si no lo tiene", async () => {
  const flow = usageFlow();
  assert.equal((await flow.call()).body.patientContact, null);

  flow.directory.clinics.set(SEDE, {
    id: SEDE,
    name: "Sede Miraflores",
    address: "Av. Larco 123",
    accountId: ACCOUNT,
    organizationId: ORG,
    patientContact: "+51987654321",
  });

  assert.equal((await flow.call()).body.patientContact, "+51987654321");
});

test("si falla DynamoDB, responde 500 con su mensaje", async (context) => {
  context.mock.method(console, "error", () => {});
  const flow = usageFlow();
  flow.missedBookings.countForAccountIn = async () => {
    throw new Error("DynamoDB no disponible");
  };

  const { status, body } = await flow.call();

  assert.equal(status, 500);
  assert.deepEqual(body, {
    message: "No pudimos cargar el uso de citas del mes. Intenta de nuevo.",
  });
});

test("sin suscripción en la cuenta, responde 500 con su mensaje", async (context) => {
  context.mock.method(console, "error", () => {});

  const { status, body } = await usageFlow({ plan: null }).call();

  assert.equal(status, 500);
  assert.deepEqual(body, {
    message: "No pudimos cargar el uso de citas del mes. Intenta de nuevo.",
  });
});

test("el 1 del mes siguiente sirve para cualquier mes, con el cambio de año", () => {
  assert.equal(renewalDayOf("2026-09"), "2026-10-01");
  assert.equal(renewalDayOf("2026-12"), "2027-01-01");
});
