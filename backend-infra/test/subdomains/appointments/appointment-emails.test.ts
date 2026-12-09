import assert from "node:assert/strict";
import { test } from "node:test";
import { SesAppointmentEmails } from "../../../src/subdomains/appointments/infrastructure/email/ses/appointment-emails";
import { capturingSes } from "../../fakes";

test("la confirmación va a su plantilla, al correo escrito, con los datos de la cita y sin el correo entre los datos", async () => {
  const { sesClient, inputs } = capturingSes();

  await new SesAppointmentEmails(sesClient, {
    fromAddress: "WizyDoc <citas@wizydoc.app>",
    confirmationTemplate: "Backend-appointment-confirmed",
  }).sendConfirmation({
    to: "lucia@example.com",
    patientName: "Lucía",
    doctorName: "Dra. Ana Pérez",
    specialty: "Pediatría",
    clinicName: "Sede Miraflores",
    clinicAddress: "Av. Larco 123",
    scheduledAt: "lunes, 21 de diciembre de 2026, 9:00 a. m.",
  });

  const [input] = inputs;
  assert.deepEqual(input.Destination, { ToAddresses: ["lucia@example.com"] });
  assert.equal(input.FromEmailAddress, "WizyDoc <citas@wizydoc.app>");
  assert.equal(
    input.Content?.Template?.TemplateName,
    "Backend-appointment-confirmed",
  );
  assert.deepEqual(JSON.parse(input.Content?.Template?.TemplateData ?? ""), {
    patientName: "Lucía",
    doctorName: "Dra. Ana Pérez",
    specialty: "Pediatría",
    clinicName: "Sede Miraflores",
    clinicAddress: "Av. Larco 123",
    scheduledAt: "lunes, 21 de diciembre de 2026, 9:00 a. m.",
  });
});
