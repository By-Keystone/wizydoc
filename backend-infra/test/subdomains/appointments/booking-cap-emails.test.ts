import assert from "node:assert/strict";
import { test } from "node:test";
import { MonthlyCapNotifier } from "../../../src/subdomains/appointments/application/monthly-cap-notifier";
import type { BookingClinic } from "../../../src/subdomains/appointments/application/ports/booking-directory.port";
import type { AccountPlan } from "../../../src/subdomains/appointments/domain/monthly-cap";
import type { GetCommandInput } from "@aws-sdk/lib-dynamodb";
import { DynamoDBOwnerContacts } from "../../../src/subdomains/appointments/infrastructure/persistence/dynamodb/owner-contacts";
import {
  InMemoryAppointmentEmails,
  InMemoryAppointments,
  InMemoryOwnerContacts,
  sequenceClient,
} from "../../fakes";

// Los criterios de docs/spec/booking-cap-emails/spec.md, con el notificador
// que llama reservar después de guardar la cita.

const ACCOUNT = "01M6MSQWFCK15Q3X04AQEQ0SA1";
const SEDE = "01M6MSQWFCK15Q3X04AQEQ0SC1";
const MONTH = "2026-12";
const OWNER = {
  email: "dueno@example.com",
  givenName: "Ana",
  familyName: "Pérez",
};

const capFlow = ({
  plan = "FREE" as AccountPlan,
  bookedThisMonth,
  patientContact = null as string | null,
}: {
  plan?: AccountPlan;
  bookedThisMonth: number;
  patientContact?: string | null;
}) => {
  const appointments = new InMemoryAppointments();
  appointments.bookingsByMonth.set(`${ACCOUNT}#${MONTH}`, bookedThisMonth);
  const owners = new InMemoryOwnerContacts();
  owners.owners.set(ACCOUNT, OWNER);
  const emails = new InMemoryAppointmentEmails();
  const notifier = new MonthlyCapNotifier(appointments, owners, emails);
  const clinic: BookingClinic = {
    id: SEDE,
    name: "Sede Miraflores",
    address: "Av. Larco 123",
    accountId: ACCOUNT,
    organizationId: "01M6MSQWFCK15Q3X04AQEQ0SB1",
    patientContact,
  };
  return {
    appointments,
    emails,
    book: (planNow: AccountPlan = plan) => {
      const key = `${ACCOUNT}#${MONTH}`;
      appointments.bookingsByMonth.set(
        key,
        (appointments.bookingsByMonth.get(key) ?? 0) + 1,
      );
      return notifier.notifyAfterBooking({
        clinic,
        plan: planNow,
        bookingMonth: MONTH,
      });
    },
    notify: (planNow: AccountPlan = plan) =>
      notifier.notifyAfterBooking({
        clinic,
        plan: planNow,
        bookingMonth: MONTH,
      }),
  };
};

test("la reserva que deja el mes en el 80 % del tope manda el aviso del 80 % al dueño de la cuenta", async () => {
  const flow = capFlow({ bookedThisMonth: 7 });

  await flow.book();

  const [notice] = flow.emails.capNotices;
  assert.equal(flow.emails.capNotices.length, 1);
  assert.equal(notice.kind, "warning");
  assert.deepEqual(notice.owner, OWNER);
  assert.equal(notice.bookedCount, 8);
  assert.equal(notice.monthlyCap, 10);
  assert.equal(notice.planName, "Gratis");
  assert.equal(notice.nextPlanName, "Consultorio");
  assert.equal(notice.nextPlanMonthlyCap, 150);
});

test("la reserva que deja el mes en el tope manda el aviso del 100 % al dueño, y no el del 80 %", async () => {
  const flow = capFlow({ bookedThisMonth: 9 });

  await flow.book();

  assert.deepEqual(
    flow.emails.capNotices.map(({ kind }) => kind),
    ["reached"],
  );
});

test("una reserva por debajo del 80 % no manda ningún aviso", async () => {
  const flow = capFlow({ bookedThisMonth: 6 });

  await flow.book();

  assert.equal(flow.emails.capNotices.length, 0);
});

test("el aviso del 80 % sale una sola vez en el mes: la reserva siguiente, ya por encima del 80 %, no lo repite", async () => {
  const flow = capFlow({ bookedThisMonth: 7 });

  await flow.book();
  await flow.book();

  assert.equal(flow.emails.capNotices.length, 1);
});

test("si el aviso del 80 % no salió (el mes saltó del 79 % al 85 % con un cambio de plan), sale con la primera reserva por encima del 80 %", async () => {
  // Con Clínica (600), 126 reservas eran el 21 %. Pasa a Consultorio (150) y
  // la reserva siguiente deja el mes en 127, el 85 %, sin pasar por 120.
  const flow = capFlow({ plan: "CONSULTORIO", bookedThisMonth: 126 });

  await flow.book();

  const [notice] = flow.emails.capNotices;
  assert.equal(notice.kind, "warning");
  assert.equal(notice.bookedCount, 127);
});

test("con otro tope en el mismo mes (cambio de plan), su aviso sale aunque ya haya salido el del tope anterior", async () => {
  const flow = capFlow({ bookedThisMonth: 7 });
  await flow.book("FREE");

  flow.appointments.bookingsByMonth.set(`${ACCOUNT}#${MONTH}`, 119);
  await flow.book("CONSULTORIO");

  assert.deepEqual(
    flow.emails.capNotices.map(({ kind, monthlyCap }) => [kind, monthlyCap]),
    [
      ["warning", 10],
      ["warning", 150],
    ],
  );
});

test("dos reservas a la vez que cruzan el 80 % mandan un solo aviso", async () => {
  const flow = capFlow({ bookedThisMonth: 8 });

  await Promise.all([flow.notify(), flow.notify()]);

  assert.equal(flow.emails.capNotices.length, 1);
});

test("una cuenta en el plan Red no recibe avisos", async () => {
  const flow = capFlow({ plan: "RED", bookedThisMonth: 10_000 });

  await flow.book();

  assert.equal(flow.emails.capNotices.length, 0);
});

test("el aviso va al correo del dueño de la cuenta, aunque la reserva sea en una sede donde el dueño no atiende, y nunca a otro administrador", async () => {
  // El destinatario sale de `OwnerUserId` de la cuenta de la sede: ni del
  // médico que atiende ni de otro administrador (Lucía).
  const DUENO = "01M6MSQWFCK15Q3X04AQEQ0SE1";
  const { client, inputs } = sequenceClient(
    { Item: { ItemType: "ACCOUNT", OwnerUserId: DUENO } },
    {
      Item: {
        ItemType: "USER",
        Email: "dueno@example.com",
        GivenName: "Ana",
        FamilyName: "Pérez",
      },
    },
  );
  const appointments = new InMemoryAppointments();
  appointments.bookingsByMonth.set(`${ACCOUNT}#${MONTH}`, 8);
  const emails = new InMemoryAppointmentEmails();

  await new MonthlyCapNotifier(
    appointments,
    new DynamoDBOwnerContacts(client, "MainTable"),
    emails,
  ).notifyAfterBooking({
    // Una sede donde atiende Lucía, administradora que no es la dueña.
    clinic: {
      id: SEDE,
      name: "Sede San Isidro",
      address: "Av. Javier Prado 456",
      accountId: ACCOUNT,
      organizationId: "01M6MSQWFCK15Q3X04AQEQ0SB1",
      patientContact: null,
    },
    plan: "FREE",
    bookingMonth: MONTH,
  });

  const [getAccount, getUser] = inputs as GetCommandInput[];
  assert.deepEqual(getAccount.Key, { PK: `ACCOUNT#${ACCOUNT}`, SK: "!" });
  assert.deepEqual(getUser.Key, { PK: `USER#${DUENO}`, SK: "!" });
  assert.deepEqual(
    emails.capNotices.map(({ owner }) => owner.email),
    ["dueno@example.com"],
  );
});

test("los avisos usan el mes de Lima de la reserva y el 1 del mes siguiente", async () => {
  const flow = capFlow({ bookedThisMonth: 7 });

  await flow.book();

  const [notice] = flow.emails.capNotices;
  assert.equal(notice.monthName, "diciembre");
  assert.equal(notice.renewsOn, "1 de enero");
  assert.deepEqual(
    [
      ...(flow.appointments.capNoticesSent.get(`${ACCOUNT}#${MONTH}#warning`) ??
        []),
    ],
    [10],
  );
});

test("con el plan Clínica, la línea del plan siguiente dice que Red se arma a la medida", async () => {
  const flow = capFlow({ plan: "CLINICA", bookedThisMonth: 479 });

  await flow.book();

  const [notice] = flow.emails.capNotices;
  assert.equal(notice.nextPlanName, "Red");
  assert.equal(notice.nextPlanMonthlyCap, null);
});

test("si la sede no tiene contacto para pacientes, el aviso suma la línea para agregarlo; si lo tiene, no", async () => {
  const without = capFlow({ bookedThisMonth: 7 });
  const withContact = capFlow({
    bookedThisMonth: 7,
    patientContact: "+51 987 654 321",
  });

  await without.book();
  await withContact.book();

  assert.equal(without.emails.capNotices[0].hasPatientContact, false);
  assert.equal(withContact.emails.capNotices[0].hasPatientContact, true);
});
