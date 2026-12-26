import assert from "node:assert/strict";
import { test } from "node:test";
import {
  GetManagedAppointmentUseCase,
  ManagedAppointmentViews,
} from "../../../src/subdomains/appointments/application/get-managed-appointment.usecase";
import { ManagedAppointments } from "../../../src/subdomains/appointments/application/managed-appointment";
import {
  type Appointment,
  createAppointment,
} from "../../../src/subdomains/appointments/domain/appointment.entity";
import {
  accessTokenOf,
  createAccessSecret,
} from "../../../src/subdomains/appointments/domain/appointment-access";
import type { AccountPlan } from "../../../src/subdomains/appointments/domain/monthly-cap";
import { handleGetManagedAppointment } from "../../../src/subdomains/appointments/handlers/get-managed-appointment.http";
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
// Lunes 14 de diciembre de 2026, 10:10 de Lima. La cita es el lunes 21.
const BOOKED_AT = new Date("2026-12-14T15:10:00.000Z");

const setup = ({
  plan = "CONSULTORIO",
  withHash = true,
}: {
  plan?: AccountPlan | null;
  withHash?: boolean;
} = {}) => {
  const access = createAccessSecret();
  const appointment: Appointment = createAppointment(
    {
      accountId: ACCOUNT,
      organizationId: ORGANIZATION,
      clinicId: SEDE,
      doctorUserId: ANA,
      patientId: PATIENT,
      specialty: "Pediatría",
      wall: { date: "2026-12-21", time: "09:00" },
      ...(withHash ? { accessSecretHash: access.secretHash } : {}),
    },
    BOOKED_AT,
  );
  const appointments = new InMemoryAppointments();
  appointments.appointments.push(appointment);
  const plans = new InMemoryAccountPlans();
  if (plan) plans.plans.set(ACCOUNT, plan);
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
  const useCaseAt = (now: Date) =>
    new GetManagedAppointmentUseCase(
      new ManagedAppointments(appointments, plans),
      new ManagedAppointmentViews(directory),
      () => now,
    );
  return {
    appointment,
    directory,
    token: accessTokenOf(appointment.id, access.secret),
    useCaseAt,
  };
};

test("con el link se ve la cita: la sede con su id, el médico, la fecha y lo que se puede hacer, sin el nombre del paciente", async () => {
  const { token, useCaseAt } = setup();

  const view = await useCaseAt(BOOKED_AT).execute(token);

  assert.deepEqual(view, {
    status: "PENDING",
    clinicId: SEDE,
    specialty: "Pediatría",
    doctorName: "Dra. Ana Rojas",
    clinicName: "Sede Miraflores",
    clinicAddress: "Av. Larco 123",
    date: "2026-12-21",
    time: "09:00",
    durationMinutes: 30,
    canCancel: true,
    rescheduleBlockedBy: null,
  });
});

test("a menos de 12 horas se ve la cita, pero no se puede cancelar ni reprogramar", async () => {
  const { token, useCaseAt } = setup();
  // Lunes 21, 21:30 de Lima del domingo: faltan 11 h 30 min.
  const view = await useCaseAt(new Date("2026-12-21T02:30:00.000Z")).execute(
    token,
  );

  assert.equal(view?.canCancel, false);
  assert.equal(view?.rescheduleBlockedBy, "DEADLINE");
});

test("ya reprogramada una vez, reprogramar queda bloqueado por el límite", async () => {
  const { appointment, token, useCaseAt } = setup();
  appointment.rescheduleCount = 1;

  const view = await useCaseAt(BOOKED_AT).execute(token);

  assert.equal(view?.canCancel, true);
  assert.equal(view?.rescheduleBlockedBy, "LIMIT");
});

test("el link no sirve si el token está roto, es de otra cita o ya empezó la cita", async () => {
  const { appointment, token, useCaseAt } = setup();
  const other = accessTokenOf(appointment.id, createAccessSecret().secret);

  for (const bad of [undefined, 42, "", "nada", `${token}x`, other]) {
    assert.equal(await useCaseAt(BOOKED_AT).execute(bad), undefined, `${bad}`);
  }
  // Lunes 21, 09:00 de Lima: la cita empieza.
  assert.equal(
    await useCaseAt(new Date("2026-12-21T14:00:00.000Z")).execute(token),
    undefined,
  );
});

test("al bajar a Gratis, o sin suscripción, el link deja de servir", async () => {
  for (const plan of ["FREE", null] as const) {
    const { token, useCaseAt } = setup({ plan });
    assert.equal(
      await useCaseAt(BOOKED_AT).execute(token),
      undefined,
      String(plan),
    );
  }
});

test("una cita reservada en Gratis no tiene link: ningún token la abre", async () => {
  const { appointment, useCaseAt } = setup({ withHash: false });
  const guess = accessTokenOf(appointment.id, createAccessSecret().secret);

  assert.equal(await useCaseAt(BOOKED_AT).execute(guess), undefined);
});

test("el handler lee el token del cuerpo y responde la vista sin caché", async () => {
  const { token, useCaseAt } = setup();

  const response = await handleGetManagedAppointment(
    { body: JSON.stringify({ token }) } as never,
    { getManagedAppointment: useCaseAt(BOOKED_AT) },
  );

  assert.equal(response.statusCode, 200);
  assert.match(response.headers?.["cache-control"] ?? "", /no-store/);
  assert.equal(JSON.parse(response.body).clinicName, "Sede Miraflores");
});

test("un link que no sirve responde 404 con su código, también sin cuerpo", async () => {
  const { useCaseAt } = setup();

  for (const body of [null, "no es json", JSON.stringify({ token: "nada" })]) {
    const response = await handleGetManagedAppointment({ body } as never, {
      getManagedAppointment: useCaseAt(BOOKED_AT),
    });
    assert.equal(response.statusCode, 404);
    assert.deepEqual(JSON.parse(response.body), {
      message: "Este enlace ya no está disponible.",
      code: "NOT_FOUND",
    });
  }
});

test("si falla la lectura responde 500 y no deja el token en los logs", async () => {
  const { token } = setup();
  const logged: unknown[] = [];
  const original = console.error;
  console.error = (...args: unknown[]) => logged.push(...args);
  try {
    const response = await handleGetManagedAppointment(
      { body: JSON.stringify({ token }) } as never,
      {
        getManagedAppointment: {
          execute: async () => {
            throw new Error(`falló con ${token}`);
          },
        },
      },
    );
    assert.equal(response.statusCode, 500);
    assert.equal(
      JSON.parse(response.body).message,
      "No pudimos cargar tu cita. Intenta de nuevo.",
    );
  } finally {
    console.error = original;
  }
  assert.ok(!JSON.stringify(logged).includes(token));
});

test("si ya no está la sede de la cita, el link tampoco sirve", async () => {
  const { directory, token, useCaseAt } = setup();
  directory.clinics.delete(SEDE);

  assert.equal(await useCaseAt(BOOKED_AT).execute(token), undefined);
});
