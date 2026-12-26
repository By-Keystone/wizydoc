import assert from "node:assert/strict";
import { test } from "node:test";
import { SesAppointmentEmails } from "../../../src/subdomains/appointments/infrastructure/email/ses/appointment-emails";
import { capturingSes } from "../../fakes";

const SETTINGS = {
  confirmationTemplate: "Backend-appointment-confirmed",
  monthlyCapWarningTemplate: "Backend-monthly-cap-warning",
  monthlyCapReachedTemplate: "Backend-monthly-cap-reached",
  frontendUrl: "https://app.wizydoc.app",
};

test("la confirmación va a su plantilla, al correo escrito, con los datos de la cita y sin el correo entre los datos", async () => {
  const { sesClient, inputs } = capturingSes();

  await new SesAppointmentEmails(sesClient, {
    fromAddress: "WizyDoc <citas@wizydoc.app>",
    ...SETTINGS,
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
    // En Gratis, sin link: la plantilla omite «Gestionar mi cita».
    manageUrl: "",
  });
});

test("en un plan de pago, la confirmación lleva el link de la cita en la ruta de platform", async () => {
  const { sesClient, inputs } = capturingSes();
  const token = `01JF0000000000000000000APT.${"A".repeat(43)}`;

  await new SesAppointmentEmails(sesClient, {
    fromAddress: "WizyDoc <citas@wizydoc.app>",
    ...SETTINGS,
  }).sendConfirmation({
    to: "lucia@example.com",
    patientName: "Lucía",
    doctorName: "Dra. Ana Pérez",
    specialty: "Pediatría",
    clinicName: "Sede Miraflores",
    clinicAddress: "Av. Larco 123",
    scheduledAt: "lunes, 21 de diciembre de 2026, 9:00 a. m.",
    accessToken: token,
  });

  const data = JSON.parse(inputs[0]?.Content?.Template?.TemplateData ?? "");
  assert.equal(
    data.manageUrl,
    `https://app.wizydoc.app/appointment/manage/${token}`,
  );
  assert.equal("accessToken" in data, false);
});

const notice = {
  kind: "warning" as const,
  owner: { email: "ana@example.com", givenName: "Ana", familyName: "Pérez" },
  accountId: "01JF0000000000000000000ACC",
  clinicId: "01JF0000000000000000000SED",
  clinicName: "Sede Miraflores",
  hasPatientContact: false,
  bookedCount: 8,
  monthlyCap: 10,
  planName: "Gratis",
  monthName: "diciembre",
  renewsOn: "1 de enero",
  nextPlanName: "Consultorio",
  nextPlanMonthlyCap: 150,
};

test("el aviso del tope va al correo del dueño, a la plantilla de su aviso, con el link de WhatsApp y el del panel de la sede", async () => {
  const { sesClient, inputs } = capturingSes();
  const emails = new SesAppointmentEmails(sesClient, {
    fromAddress: "WizyDoc <citas@wizydoc.app>",
    ...SETTINGS,
  });

  await emails.sendMonthlyCapNotice(notice);
  await emails.sendMonthlyCapNotice({ ...notice, kind: "reached" });

  const [warning, reached] = inputs;
  assert.deepEqual(warning.Destination, { ToAddresses: ["ana@example.com"] });
  assert.equal(
    warning.Content?.Template?.TemplateName,
    "Backend-monthly-cap-warning",
  );
  assert.equal(
    reached.Content?.Template?.TemplateName,
    "Backend-monthly-cap-reached",
  );
  const data = JSON.parse(warning.Content?.Template?.TemplateData ?? "");
  assert.deepEqual(data, {
    ownerName: "Ana",
    hasPatientContact: false,
    bookedCount: 8,
    monthlyCap: 10,
    planName: "Gratis",
    monthName: "diciembre",
    renewsOn: "1 de enero",
    nextPlanName: "Consultorio",
    nextPlanMonthlyCap: 150,
    requestPlanUrl: `https://wa.me/51993953674?text=${encodeURIComponent(
      "Hola, soy Ana Pérez (ana@example.com), de Sede Miraflores. Quiero activar el plan Consultorio en WizyDoc.",
    )}`,
    panelUrl:
      "https://app.wizydoc.app/account/01JF0000000000000000000ACC/clinic/01JF0000000000000000000SED/dashboard",
  });
});

test("sin nombre del dueño ni tope del plan siguiente, los datos van vacíos para que la plantilla los omita", async () => {
  const { sesClient, inputs } = capturingSes();

  await new SesAppointmentEmails(sesClient, {
    fromAddress: "WizyDoc <citas@wizydoc.app>",
    ...SETTINGS,
  }).sendMonthlyCapNotice({
    ...notice,
    owner: { email: "ana@example.com", givenName: null, familyName: null },
    nextPlanName: "Red",
    nextPlanMonthlyCap: null,
  });

  const data = JSON.parse(inputs[0].Content?.Template?.TemplateData ?? "");
  assert.equal(data.ownerName, "");
  assert.equal(data.nextPlanMonthlyCap, "");
  assert.match(
    new URL(data.requestPlanUrl).searchParams.get("text") ?? "",
    /^Hola, soy ana@example\.com, de Sede Miraflores\./,
  );
});
