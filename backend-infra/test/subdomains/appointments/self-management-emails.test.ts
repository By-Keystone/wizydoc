import assert from "node:assert/strict";
import { test } from "node:test";
import { SesSelfManagementEmails } from "../../../src/subdomains/appointments/infrastructure/email/ses/self-management-emails";
import { capturingSes, templateDataOf } from "../../fakes";

const SETTINGS = {
  fromAddress: "WizyDoc <citas@wizydoc.app>",
  templates: {
    cancelledPatient: "Backend-appointment-cancelled-patient",
    cancelledDoctor: "Backend-appointment-cancelled-doctor",
    rescheduledPatient: "Backend-appointment-rescheduled-patient",
    rescheduledDoctor: "Backend-appointment-rescheduled-doctor",
  },
  frontendUrl: "https://app.wizydoc.app",
};
const TOKEN = `01JF0000000000000000000APT.${"A".repeat(43)}`;

test("el aviso al paciente va a su plantilla, al correo de la reserva, con el mismo link de su cita y sin nombre", async () => {
  const { sesClient, inputs } = capturingSes();

  await new SesSelfManagementEmails(sesClient, SETTINGS).sendToPatient({
    to: "lucia@example.com",
    accessToken: TOKEN,
  });

  const [input] = inputs;
  assert.deepEqual(input.Destination, { ToAddresses: ["lucia@example.com"] });
  assert.equal(
    input.Content?.Template?.TemplateName,
    "Backend-appointment-cancelled-patient",
  );
  assert.deepEqual(templateDataOf(input), {
    manageUrl: `https://app.wizydoc.app/appointment/manage/${TOKEN}`,
  });
});

test("el aviso al médico lleva la fecha, la especialidad, el motivo y el link a su panel, sin datos del paciente", async () => {
  const { sesClient, inputs } = capturingSes();

  await new SesSelfManagementEmails(sesClient, SETTINGS).sendToDoctor({
    to: "ana@example.com",
    doctorName: null,
    clinicName: "Sede Miraflores",
    scheduledAt: "lunes, 21 de diciembre de 2026, 9:00 a. m.",
    specialty: "Pediatría",
    reason: "Me atenderé en otro lugar",
    accountId: "01M6MSQWFCK15Q3X04AQEQ0SA1",
    clinicId: "01M6MSQWFCK15Q3X04AQEQ0SC1",
  });

  const [input] = inputs;
  assert.deepEqual(input.Destination, { ToAddresses: ["ana@example.com"] });
  assert.equal(
    input.Content?.Template?.TemplateName,
    "Backend-appointment-cancelled-doctor",
  );
  assert.deepEqual(templateDataOf(input), {
    // Sin nombre, la plantilla saluda «Hola:».
    doctorName: "",
    clinicName: "Sede Miraflores",
    scheduledAt: "lunes, 21 de diciembre de 2026, 9:00 a. m.",
    specialty: "Pediatría",
    reason: "Me atenderé en otro lugar",
    agendaUrl:
      "https://app.wizydoc.app/account/01M6MSQWFCK15Q3X04AQEQ0SA1/clinic/01M6MSQWFCK15Q3X04AQEQ0SC1/dashboard",
  });
});

test("el aviso de reprogramar al paciente va a su plantilla, al correo de la reserva, con la cita nueva, el link y sin nombre", async () => {
  const { sesClient, inputs } = capturingSes();

  await new SesSelfManagementEmails(
    sesClient,
    SETTINGS,
  ).sendRescheduleToPatient({
    to: "lucia@example.com",
    accessToken: TOKEN,
    scheduledAt: "martes, 22 de diciembre de 2026, 10:30 a. m.",
    dayMonth: "22/12",
    time: "10:30",
    durationMinutes: 30,
    specialty: "Pediatría",
    doctorName: "Dra. Ana Rojas",
    clinicName: "Sede Miraflores",
    clinicAddress: "Av. Larco 123",
  });

  const [input] = inputs;
  assert.deepEqual(input.Destination, { ToAddresses: ["lucia@example.com"] });
  assert.equal(
    input.Content?.Template?.TemplateName,
    "Backend-appointment-rescheduled-patient",
  );
  assert.deepEqual(templateDataOf(input), {
    scheduledAt: "martes, 22 de diciembre de 2026, 10:30 a. m.",
    dayMonth: "22/12",
    time: "10:30",
    durationMinutes: 30,
    specialty: "Pediatría",
    doctorName: "Dra. Ana Rojas",
    clinicName: "Sede Miraflores",
    clinicAddress: "Av. Larco 123",
    manageUrl: `https://app.wizydoc.app/appointment/manage/${TOKEN}`,
  });
});

test("el aviso de reprogramar al médico lleva antes y ahora y el link a su panel, sin datos del paciente", async () => {
  const { sesClient, inputs } = capturingSes();

  await new SesSelfManagementEmails(sesClient, SETTINGS).sendRescheduleToDoctor(
    {
      to: "ana@example.com",
      doctorName: "Ana",
      doctorFullName: "Dra. Ana Rojas",
      clinicName: "Sede Miraflores",
      previousScheduledAt: "lunes, 21 de diciembre de 2026, 9:00 a. m.",
      scheduledAt: "martes, 22 de diciembre de 2026, 10:30 a. m.",
      durationMinutes: 30,
      specialty: "Pediatría",
      accountId: "01M6MSQWFCK15Q3X04AQEQ0SA1",
      clinicId: "01M6MSQWFCK15Q3X04AQEQ0SC1",
    },
  );

  const [input] = inputs;
  assert.equal(
    input.Content?.Template?.TemplateName,
    "Backend-appointment-rescheduled-doctor",
  );
  assert.deepEqual(templateDataOf(input), {
    doctorName: "Ana",
    doctorFullName: "Dra. Ana Rojas",
    clinicName: "Sede Miraflores",
    previousScheduledAt: "lunes, 21 de diciembre de 2026, 9:00 a. m.",
    scheduledAt: "martes, 22 de diciembre de 2026, 10:30 a. m.",
    durationMinutes: 30,
    specialty: "Pediatría",
    agendaUrl:
      "https://app.wizydoc.app/account/01M6MSQWFCK15Q3X04AQEQ0SA1/clinic/01M6MSQWFCK15Q3X04AQEQ0SC1/dashboard",
  });
});

test("una Lambda sin la plantilla de un aviso falla al mandarlo, no lo manda a otra", async () => {
  const { sesClient, inputs } = capturingSes();

  await assert.rejects(
    new SesSelfManagementEmails(sesClient, {
      ...SETTINGS,
      templates: { cancelledPatient: "Backend-appointment-cancelled-patient" },
    }).sendRescheduleToPatient({
      to: "lucia@example.com",
      accessToken: TOKEN,
      scheduledAt: "",
      dayMonth: "",
      time: "",
      durationMinutes: 30,
      specialty: "",
      doctorName: "",
      clinicName: "",
      clinicAddress: "",
    }),
    /Falta la plantilla rescheduledPatient/,
  );
  assert.equal(inputs.length, 0);
});
