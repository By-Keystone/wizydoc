import type { APIRequestContext, Page } from "@playwright/test";
import { FAKE_BACKEND_URL } from "../support/env";
import { reachScheduleStepServerless } from "../support/serverless-sign-up";
import { expect, test } from "../support/test";
import { uniqueEmail } from "../support/users";

// Los pacientes con `serverless` (docs/features/pacientes-serverless/plan.md).
// El falso backend siembra 25 pacientes por cuenta, de a 20 por página. El
// correo elige el caso: `gratis` recibe 402 y `asistente` entra a la sede con
// rol `USER`.

const SEE_MORE_PATIENTS = "Ver más pacientes";
const PLAN_NOTICE = "Tu plan no permite hacer uso de esta función";
const RECORD_SAVED = "Ficha actualizada";
const HEALTH_DATA_READ_ONLY_NOTE =
  "Los datos de salud solo los edita personal sanitario.";

async function finishOnboarding(page: Page, email: string) {
  await reachScheduleStepServerless(page, email);
  await Promise.all([
    page.waitForResponse((candidate) =>
      (candidate.headers()["x-action-redirect"] ?? "").includes("/dashboard"),
    ),
    page.getByRole("button", { name: "Lo hago después" }).click(),
  ]);
  await page.waitForURL(/\/dashboard$/);
}

const clinicPatientsOf = (email: string) =>
  `/account/account-${email}/clinic/clinic-${email}/patients`;
const organizationPatientsOf = (email: string) =>
  `/account/account-${email}/organization/org-${email}/patients`;

const patientRows = (page: Page) =>
  page.getByRole("row").filter({ has: page.getByRole("cell") });

const searchBox = (page: Page) =>
  page.getByRole("searchbox", { name: "Buscar paciente" });

async function openPatients(page: Page, path: string) {
  await page.goto(path);
  await expect(
    page.getByRole("heading", { name: "Pacientes", level: 1 }),
  ).toBeVisible();
}

async function patientRequests(request: APIRequestContext, email: string) {
  const response = await request.get(
    `${FAKE_BACKEND_URL}/__requests?email=${encodeURIComponent(email)}`,
  );
  const recorded: { path: string; body?: Record<string, unknown> }[] =
    await response.json();
  return recorded.filter(({ path }) => path.includes("/patients"));
}

test("En la sede, «Pacientes» lista a los pacientes de la ficha más nueva a la más antigua, y «Ver más pacientes» trae la página siguiente", async ({
  page,
  request,
}) => {
  const email = uniqueEmail("fichassede");
  await finishOnboarding(page, email);

  await openPatients(page, clinicPatientsOf(email));

  await expect(patientRows(page)).toHaveCount(20);
  await expect(patientRows(page).first()).toContainText("Paciente25 Torres");
  await page.getByRole("button", { name: SEE_MORE_PATIENTS }).click();
  await expect(patientRows(page)).toHaveCount(25);
  await expect(patientRows(page).last()).toContainText("Lucía Núñez");
  await expect(
    page.getByRole("button", { name: SEE_MORE_PATIENTS }),
  ).toHaveCount(0);

  const paths = (await patientRequests(request, email)).map(({ path }) => path);
  expect(paths).toContain(
    `/api/clinics/clinic-${encodeURIComponent(email)}/patients`,
  );
});

test("En la organización, la lista usa la ruta de la organización", async ({
  page,
  request,
}) => {
  const email = uniqueEmail("fichasorg");
  await finishOnboarding(page, email);

  await openPatients(page, organizationPatientsOf(email));

  await expect(patientRows(page)).toHaveCount(20);
  const paths = (await patientRequests(request, email)).map(({ path }) => path);
  expect(paths).toContain(
    `/api/organizations/org-${encodeURIComponent(email)}/patients`,
  );
});

test("Buscar por nombre sin tildes o por los dígitos del documento muestra sólo a quienes coinciden, con el término en el cuerpo", async ({
  page,
  request,
}) => {
  const email = uniqueEmail("fichasbusca");
  await finishOnboarding(page, email);
  await openPatients(page, clinicPatientsOf(email));

  await searchBox(page).fill("lucia nunez");
  await expect(patientRows(page)).toHaveCount(1);
  await expect(patientRows(page).first()).toContainText("Lucía Núñez");

  await searchBox(page).fill("");
  await searchBox(page).fill("40000002");
  await expect(patientRows(page)).toHaveCount(1);
  await expect(patientRows(page).first()).toContainText("Ana Rojas");

  const searches = (await patientRequests(request, email)).filter(({ path }) =>
    path.endsWith("/patients/search"),
  );
  expect(searches.map(({ body }) => body?.search)).toContain("40000002");
});

test("Abrir un paciente muestra su ficha, su historial con la sede y el médico, y un administrador la edita, datos de salud incluidos", async ({
  page,
  request,
}) => {
  const email = uniqueEmail("fichasedita");
  await finishOnboarding(page, email);
  await openPatients(page, clinicPatientsOf(email));

  // Ana Rojas es de las más antiguas: está en la segunda página.
  await searchBox(page).fill("ana rojas");
  await expect(patientRows(page)).toHaveCount(1);
  await page.getByRole("link", { name: "Ana Rojas" }).click();
  await expect(
    page.getByRole("heading", { name: "Ana Rojas", level: 1 }),
  ).toBeVisible();
  await expect(page.getByText("Dra. Ana Rojas").first()).toBeVisible();
  await expect(page.getByText("Sede Miraflores").first()).toBeVisible();

  await page.getByRole("tab", { name: "Ficha", exact: true }).click();
  await page.getByRole("button", { name: "Editar ficha" }).click();
  await page.getByLabel("Teléfono").fill("+51933444555");
  await page.getByLabel("Grupo sanguíneo").fill("O+");
  await page.getByRole("button", { name: "Guardar cambios" }).click();

  await expect(page.getByText(RECORD_SAVED)).toBeVisible();
  await expect(page.getByText("+51933444555").first()).toBeVisible();
  // La que trae cuerpo es el PATCH; la ficha se lee sin cuerpo.
  const patch = (await patientRequests(request, email)).find(
    ({ path, body }) => path.endsWith("/patients/patient-02") && body,
  );
  expect(patch?.path).toBe(
    `/api/clinics/clinic-${encodeURIComponent(email)}/patients/patient-02`,
  );
  expect(patch?.body).toMatchObject({
    phone: "+51933444555",
    bloodType: "O+",
  });
});

test("En la organización, la ficha se abre y se guarda con las rutas de la organización", async ({
  page,
  request,
}) => {
  const email = uniqueEmail("fichasorgedita");
  await finishOnboarding(page, email);
  await page.goto(`${organizationPatientsOf(email)}/patient-01`);
  await expect(
    page.getByRole("heading", { name: "Lucía Núñez", level: 1 }),
  ).toBeVisible();

  await page.getByRole("tab", { name: "Ficha", exact: true }).click();
  await page.getByRole("button", { name: "Editar ficha" }).click();
  await page.getByLabel("Teléfono").fill("+51955666777");
  await page.getByRole("button", { name: "Guardar cambios" }).click();

  await expect(page.getByText(RECORD_SAVED)).toBeVisible();
  const patch = (await patientRequests(request, email)).find(
    ({ path, body }) => path.endsWith("/patients/patient-01") && body,
  );
  expect(patch?.path).toBe(
    `/api/organizations/org-${encodeURIComponent(email)}/patients/patient-01`,
  );
});

test("Quien no es administrador ni médico no ve los datos de salud como editables y puede corregir el teléfono", async ({
  page,
  request,
}) => {
  const email = uniqueEmail("fichasasistente");
  await finishOnboarding(page, email);
  await page.goto(`${clinicPatientsOf(email)}/patient-03`);
  await expect(
    page.getByRole("heading", { name: "José Pérez", level: 1 }),
  ).toBeVisible();

  await page.getByRole("tab", { name: "Ficha", exact: true }).click();
  await expect(page.getByText(HEALTH_DATA_READ_ONLY_NOTE)).toBeVisible();
  await page.getByRole("button", { name: "Editar ficha" }).click();
  await expect(page.getByLabel("Grupo sanguíneo")).toHaveCount(0);
  await page.getByLabel("Teléfono").fill("+51911222333");
  await page.getByRole("button", { name: "Guardar cambios" }).click();

  await expect(page.getByText(RECORD_SAVED)).toBeVisible();
  const patch = (await patientRequests(request, email)).find(({ body }) =>
    Boolean(body),
  );
  expect(patch?.body?.phone).toBe("+51911222333");
  expect(patch?.body).not.toHaveProperty("bloodType");
});

test("En Gratis, la lista y la ficha muestran la mejora de plan", async ({
  page,
}) => {
  const email = uniqueEmail("fichasgratis");
  await finishOnboarding(page, email);

  await openPatients(page, clinicPatientsOf(email));
  await expect(page.getByText(PLAN_NOTICE)).toBeVisible();
  await expect(page.getByRole("table")).toHaveCount(0);

  await page.goto(`${clinicPatientsOf(email)}/patient-01`);
  await expect(page.getByText(PLAN_NOTICE)).toBeVisible();
  await expect(page.getByText("Lucía Núñez")).toHaveCount(0);
});
