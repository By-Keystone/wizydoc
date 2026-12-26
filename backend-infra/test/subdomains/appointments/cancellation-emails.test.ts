import assert from "node:assert/strict";
import { test } from "node:test";
import { SesCancellationEmails } from "../../../src/subdomains/appointments/infrastructure/email/ses/cancellation-emails";
import { capturingSes, templateDataOf } from "../../fakes";

const SETTINGS = {
  fromAddress: "WizyDoc <citas@wizydoc.app>",
  patientTemplate: "Backend-appointment-cancelled-patient",
  doctorTemplate: "Backend-appointment-cancelled-doctor",
  frontendUrl: "https://app.wizydoc.app",
};
const TOKEN = `01JF0000000000000000000APT.${"A".repeat(43)}`;

test("el aviso al paciente va a su plantilla, al correo de la reserva, con el mismo link de su cita y sin nombre", async () => {
  const { sesClient, inputs } = capturingSes();

  await new SesCancellationEmails(sesClient, SETTINGS).sendToPatient({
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

  await new SesCancellationEmails(sesClient, SETTINGS).sendToDoctor({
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
