import type { APIRequestContext, Page } from "@playwright/test";
import { FAKE_BACKEND_URL } from "../support/env";
import { reachScheduleStepServerless } from "../support/serverless-sign-up";
import { expect, test } from "../support/test";
import { uniqueEmail } from "../support/users";

// Inicio de la sede con `serverless`, primera parte: el uso del mes
// (docs/features/inicio-sede-uso-mes/plan.md). En el falso backend, el correo
// elige el caso: `medico` entra como médico sin `ADMIN` y `tope` llegó al tope
// del mes, con 3 reservas perdidas. La guía de primeros pasos sigue
// docs/features/primeros-pasos-serverless/plan.md; con `fallaguia`, el falso
// backend no entrega las especialidades.

async function finishOnboarding(
  page: Page,
  email: string,
  button: "Lo hago después" | "Guardar horario",
) {
  await reachScheduleStepServerless(page, email);
  if (button === "Guardar horario") {
    await page.getByRole("button", { name: "Agregar rango" }).first().click();
  }
  await Promise.all([
    page.waitForResponse((candidate) =>
      (candidate.headers()["x-action-redirect"] ?? "").includes("/dashboard"),
    ),
    page.getByRole("button", { name: button }).click(),
  ]);
  await page.waitForURL(/\/dashboard$/);
}

const clinicHomeOf = (email: string) =>
  `/account/account-${email}/clinic/clinic-${email}/dashboard`;

async function openClinicHome(page: Page, email: string) {
  await page.goto(clinicHomeOf(email));
  await expect(page.getByRole("heading", { name: /^Hola, / })).toBeVisible();
}

// Las tarjetas de métricas: el número y su etiqueta, dentro del contenido de la
// página (el menú lateral también dice «Usuarios»).
const statCard = (page: Page, label: string) =>
  page
    .getByRole("main")
    .locator("div.rounded-xl")
    .filter({ has: page.getByText(label, { exact: true }) })
    .filter({ hasNot: page.locator("ul") });

const firstSteps = (page: Page) =>
  page.getByRole("region", { name: /para recibir citas|para aparecer/ });

async function requestedPaths(request: APIRequestContext, email: string) {
  const response = await request.get(
    `${FAKE_BACKEND_URL}/__requests?email=${encodeURIComponent(email)}`,
  );
  const recorded: { path: string }[] = await response.json();
  return recorded.map(({ path }) => path);
}

async function usageRequests(request: APIRequestContext, email: string) {
  const response = await request.get(
    `${FAKE_BACKEND_URL}/__requests?email=${encodeURIComponent(email)}`,
  );
  const recorded: { path: string }[] = await response.json();
  return recorded.filter(({ path }) => path.endsWith("/booking-usage"));
}

test("el administrador de la sede ve Inicio sin error, con la tarjeta de uso del mes: las reservas del mes, el tope y el plan siguiente", async ({
  page,
}) => {
  const email = uniqueEmail("iniciosede");
  // Con horario aparece en el link: ve «Copiar link» y la tarjeta.
  await finishOnboarding(page, email, "Guardar horario");

  await openClinicHome(page, email);

  await expect(
    page.getByText(/Llevas 8 de las 10 citas de tu plan/),
  ).toBeVisible();
  await expect(
    page.getByText("El plan Consultorio incluye 150 citas al mes."),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Copiar link de reservas" }),
  ).toBeVisible();
  // Desde docs/features/contacto-sede-serverless, el administrador puede
  // agregar el número para sus pacientes.
  await expect(
    page.getByRole("button", { name: /Agregar número/ }),
  ).toBeVisible();
});

test("con reservas perdidas, la tarjeta dice «Este mes, N pacientes intentaron reservar y no pudieron»", async ({
  page,
}) => {
  const email = uniqueEmail("iniciosedetope");
  await finishOnboarding(page, email, "Guardar horario");

  await openClinicHome(page, email);

  await expect(
    page.getByText(
      /Este mes,\s*3 pacientes\s*intentaron reservar y no pudieron/,
    ),
  ).toBeVisible();
});

test("un médico sin rol ADMIN ve Inicio sin la tarjeta de uso", async ({
  page,
  request,
}) => {
  const email = uniqueEmail("iniciosedemedico");
  await finishOnboarding(page, email, "Guardar horario");

  await openClinicHome(page, email);

  await expect(page.getByText(/citas de tu plan/)).toHaveCount(0);
  expect(await usageRequests(request, email)).toHaveLength(0);
});

test("en Gratis, en lugar de las métricas, Inicio muestra la mejora de plan cuando la tarjeta de uso no la ofrece", async ({
  page,
}) => {
  // El médico sin ADMIN no ve la tarjeta de uso: la mejora la da el bloque de
  // métricas.
  const email = uniqueEmail("iniciosedemedicogratis");
  await finishOnboarding(page, email, "Guardar horario");

  await openClinicHome(page, email);

  await expect(
    page.getByRole("link", { name: "Pedir el plan Clínica" }),
  ).toBeVisible();
  await expect(statCard(page, "Médicos")).toHaveCount(0);
});

test("con el link funcionando, se ve el estado del link con «Copiar link de reservas»", async ({
  page,
}) => {
  const email = uniqueEmail("iniciosedelink");
  await finishOnboarding(page, email, "Guardar horario");

  await openClinicHome(page, email);

  await expect(
    page.getByText("Tus pacientes ya pueden reservar desde el link."),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Copiar link de reservas" }),
  ).toBeVisible();
  await expect(firstSteps(page)).toHaveCount(0);
});

test("con el link cerrado por el tope, el estado del link lo dice", async ({
  page,
}) => {
  const email = uniqueEmail("iniciosedetopelink");
  await finishOnboarding(page, email, "Guardar horario");

  await openClinicHome(page, email);

  await expect(
    page.getByText("Tu link no está recibiendo reservas este mes."),
  ).toBeVisible();
});

test("Inicio muestra «Citas de hoy» con las citas del backend: la hora, el paciente, la especialidad, la duración, el médico, el teléfono y el estado", async ({
  page,
}) => {
  const email = uniqueEmail("iniciosedecitas");
  await finishOnboarding(page, email, "Guardar horario");

  await openClinicHome(page, email);

  const list = page
    .locator("section")
    .filter({ has: page.getByRole("heading", { name: "Citas de hoy" }) });
  const items = list.getByRole("listitem");
  await expect(items).toHaveCount(2);
  await expect(items.first()).toContainText("09:00");
  await expect(items.first()).toContainText("Luis Ramos");
  await expect(items.first()).toContainText("Pediatría · 30 min · Dra. Dueña");
  await expect(
    items.first().getByRole("link", { name: "+51987654321" }),
  ).toHaveAttribute("href", "tel:+51987654321");
  await expect(items.nth(1)).toContainText("Rosa Quispe");
  await expect(items.nth(1)).toContainText("Cancelada");
});

test("sin citas, Inicio dice «No hay citas programadas para hoy.»", async ({
  page,
}) => {
  const email = uniqueEmail("iniciosedesincitas");
  await finishOnboarding(page, email, "Guardar horario");

  await openClinicHome(page, email);

  await expect(
    page.getByText("No hay citas programadas para hoy."),
  ).toBeVisible();
});

test("en Gratis, si la tarjeta de uso ya ofrece la mejora de plan, Inicio no muestra las métricas ni otra mejora", async ({
  page,
  request,
}) => {
  const email = uniqueEmail("iniciosedegratis");
  await finishOnboarding(page, email, "Guardar horario");

  await openClinicHome(page, email);

  await expect(
    page.getByText(/Llevas 8 de las 10 citas de tu plan/),
  ).toBeVisible();
  await expect(statCard(page, "Médicos")).toHaveCount(0);
  await expect(statCard(page, "Usuarios")).toHaveCount(0);
  await expect(
    page.getByRole("link", { name: "Pedir el plan Clínica" }),
  ).toHaveCount(0);
  expect(
    (await requestedPaths(request, email)).some((path) =>
      path.endsWith("/metrics"),
    ),
  ).toBe(true);
});

test("en Clínica, un administrador ve las tarjetas «Citas de hoy», «Médicos» y «Usuarios»", async ({
  page,
}) => {
  const email = uniqueEmail("iniciosedeclinica");
  await finishOnboarding(page, email, "Guardar horario");

  await openClinicHome(page, email);

  await expect(statCard(page, "Citas de hoy")).toContainText("2");
  await expect(statCard(page, "Médicos")).toContainText("1");
  await expect(statCard(page, "Usuarios")).toContainText("2");
});

test("el dueño que terminó el onboarding sin horario ve la guía: la especialidad lista y el horario pendiente, con su botón a «Mi disponibilidad»", async ({
  page,
}) => {
  const email = uniqueEmail("iniciosedeguia");
  await finishOnboarding(page, email, "Lo hago después");

  await openClinicHome(page, email);

  const guide = firstSteps(page);
  await expect(guide).toBeVisible();
  await expect(
    guide.getByRole("heading", { name: "Te falta 1 paso para recibir citas" }),
  ).toBeVisible();
  const specialtyStep = guide
    .getByRole("listitem")
    .filter({ hasText: "Elige tu especialidad" });
  await expect(specialtyStep).toContainText("Listo");
  await expect(specialtyStep).toContainText("Pediatría");
  const scheduleStep = guide
    .getByRole("listitem")
    .filter({ hasText: "Define tu horario de atención" });
  await expect(scheduleStep).toContainText("Pendiente");
  await expect(
    scheduleStep.getByRole("link", { name: "Definir horario" }),
  ).toHaveAttribute("href", /\/clinic\/clinic-[^/]+\/profile\/availability$/);

  await expect(
    page.getByText(/Llevas 8 de las 10 citas de tu plan/),
  ).toBeVisible();
});

test("después de guardar el horario desde la guía, la guía ya no se ve y aparece «Copiar link de reservas»", async ({
  page,
}) => {
  const email = uniqueEmail("iniciosedeguiahorario");
  await finishOnboarding(page, email, "Lo hago después");
  await openClinicHome(page, email);

  await firstSteps(page).getByRole("link", { name: "Definir horario" }).click();
  await page.waitForURL(/\/profile\/availability$/);
  await page.getByRole("button", { name: "Agregar rango" }).first().click();
  await page.getByRole("button", { name: "Guardar disponibilidad" }).click();
  await expect(
    page.getByText("Disponibilidad guardada correctamente"),
  ).toBeVisible();
  await openClinicHome(page, email);

  await expect(firstSteps(page)).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Copiar link de reservas" }),
  ).toBeVisible();
});

test("si no se pueden leer las especialidades, se ve sólo «Copiar link de reservas», sin la guía", async ({
  page,
}) => {
  const email = uniqueEmail("iniciosedefallaguia");
  await finishOnboarding(page, email, "Lo hago después");

  await openClinicHome(page, email);

  await expect(
    page.getByRole("button", { name: "Copiar link de reservas" }),
  ).toBeVisible();
  await expect(firstSteps(page)).toHaveCount(0);
});

test("en Clínica, un médico sin rol ADMIN ve sólo la tarjeta «Citas de hoy»", async ({
  page,
}) => {
  const email = uniqueEmail("iniciosedemedicoclinica");
  await finishOnboarding(page, email, "Guardar horario");

  await openClinicHome(page, email);

  await expect(statCard(page, "Citas de hoy")).toContainText("1");
  await expect(statCard(page, "Médicos")).toHaveCount(0);
  await expect(statCard(page, "Usuarios")).toHaveCount(0);
});

// El «WhatsApp o teléfono para pacientes»
// (docs/features/contacto-sede-serverless). Con `tope`, el link está cerrado y
// la tarjeta dice qué ven los pacientes.
async function addPatientContact(page: Page, phone: string) {
  await page.getByRole("button", { name: "Agregar número" }).click();
  await page
    .getByLabel("WhatsApp o teléfono para pacientes", { exact: true })
    .fill(phone);
  await page.getByRole("button", { name: "Guardar", exact: true }).click();
}

test("el administrador agrega un número desde Inicio y la tarjeta muestra el número que ven sus pacientes", async ({
  page,
}) => {
  const email = uniqueEmail("iniciosedetopenumero");
  await finishOnboarding(page, email, "Guardar horario");
  await openClinicHome(page, email);
  await expect(page.getByText(/ningún número para contactarte/)).toBeVisible();

  await addPatientContact(page, "987 654 321");

  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(
    page.getByText(/Tus pacientes ven el aviso .* y el número 987 654 321/),
  ).toBeVisible();
  await page.reload();
  await expect(page.getByText(/y el número 987 654 321/)).toBeVisible();
});

test("un número inválido muestra el mensaje del backend bajo el campo y el diálogo sigue abierto", async ({
  page,
}) => {
  const email = uniqueEmail("iniciosedetopeinvalido");
  await finishOnboarding(page, email, "Guardar horario");
  await openClinicHome(page, email);

  await addPatientContact(page, "12345");

  const dialog = page.getByRole("dialog");
  await expect(
    dialog.getByText(
      "Escribe un celular de 9 dígitos que empiece con 9, o un fijo con su código de ciudad.",
    ),
  ).toBeVisible();
  await expect(
    dialog.getByLabel("WhatsApp o teléfono para pacientes", { exact: true }),
  ).toHaveValue("12345");
});

test("con el link cerrado por el tope, el paciente ve el número guardado", async ({
  page,
}) => {
  const email = uniqueEmail("iniciosedetopepaciente");
  await finishOnboarding(page, email, "Guardar horario");
  await openClinicHome(page, email);
  await addPatientContact(page, "912 345 678");
  await expect(page.getByText(/y el número 912 345 678/)).toBeVisible();

  // Sin codificar: el id de la sede del falso backend lleva el correo, y los
  // de verdad son ULID.
  await page.goto(`/clinic/clinic-${email}/create-appointment`);

  await expect(
    page.getByText(
      "Este consultorio no está recibiendo reservas en línea por ahora",
    ),
  ).toBeVisible();
  await expect(page.getByText(/912 345 678/)).toBeVisible();
});

test("el administrador cambia el número y, si lo deja vacío, lo quita", async ({
  page,
}) => {
  const email = uniqueEmail("iniciosedetopequitar");
  await finishOnboarding(page, email, "Guardar horario");
  await openClinicHome(page, email);
  await addPatientContact(page, "987 654 321");
  await expect(page.getByText(/y el número 987 654 321/)).toBeVisible();

  await page.getByRole("button", { name: /Cambiar/ }).click();
  await page
    .getByLabel("WhatsApp o teléfono para pacientes", { exact: true })
    .fill("");
  await page.getByRole("button", { name: "Guardar", exact: true }).click();

  await expect(page.getByText(/ningún número para contactarte/)).toBeVisible();
});
