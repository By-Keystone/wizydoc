import type { APIRequestContext, BrowserContext, Page } from "@playwright/test";
import { FAKE_BACKEND_URL } from "../support/env";
import { reachScheduleStepServerless } from "../support/serverless-sign-up";
import { expect, test } from "../support/test";
import { uniqueEmail } from "../support/users";

const SESSION_COOKIES = [
  "session_id_token",
  "session_access_token",
  "session_refresh_token",
];
const RESOURCE_COOKIES = ["resource_id", "resource_type"];
const DUPLICATED_NAME = "Ya tienes una organización con ese nombre.";

interface RecordedRequest {
  path: string;
  body?: Record<string, unknown>;
}

async function requestsFor(
  request: APIRequestContext,
  email: string,
  path: string,
): Promise<RecordedRequest[]> {
  const response = await request.get(
    `${FAKE_BACKEND_URL}/__requests?email=${encodeURIComponent(email)}`,
  );
  const recorded: RecordedRequest[] = await response.json();
  return recorded.filter((entry) => entry.path === path);
}

// Termina el onboarding con «Lo hago después». Inicio de la sede todavía no
// funciona con `serverless` (D-2 de docs/features/seleccion-recursos/plan.md),
// así que se espera la respuesta de la action y no lo que muestra.
async function finishOnboarding(page: Page, email: string) {
  await reachScheduleStepServerless(page, email);
  await Promise.all([
    page.waitForResponse((candidate) =>
      (candidate.headers()["x-action-redirect"] ?? "").includes("/dashboard"),
    ),
    page.getByRole("button", { name: "Lo hago después" }).click(),
  ]);
  // El guard de Inicio también lee la lista: se espera a que termine para
  // que no se cuele en lo que cuentan las pruebas.
  await page.waitForURL(/\/dashboard$/);
  await page.getByRole("complementary").waitFor();
}

const selectPathOf = (email: string) => `/account/account-${email}/select`;

async function cookieNames(context: BrowserContext, names: string[]) {
  return (await context.cookies())
    .map((cookie) => cookie.name)
    .filter((name) => names.includes(name));
}

async function openCreateOrganization(page: Page) {
  await page.getByRole("button", { name: "Crear organización" }).click();
  return page.getByRole("dialog", { name: "Nueva organización" });
}

test("con una sola sede, «Elige dónde entrar» lleva directo a su Inicio", async ({
  page,
}) => {
  const email = uniqueEmail("elegir");
  await finishOnboarding(page, email);
  // Inicio todavía falla con `serverless`: se reemplaza por una página
  // mínima para comprobar sólo a dónde lleva «Elige dónde entrar».
  await page.route("**/dashboard**", (route) =>
    route.fulfill({ contentType: "text/html", body: "<p>Inicio</p>" }),
  );

  await page.goto(selectPathOf(email));

  await expect(page.getByText("Inicio", { exact: true })).toBeVisible();
  expect(decodeURIComponent(page.url())).toContain(
    `/account/account-${email}/clinic/clinic-${email}/dashboard`,
  );
});

test("con ?switch se ve la organización con «Tu rol: Administrador» y su sede con «Entrar»", async ({
  page,
  request,
}) => {
  const email = uniqueEmail("cambiar");
  await finishOnboarding(page, email);

  const before = await requestsFor(request, email, "/api/users/me/memberships");
  await page.goto(`${selectPathOf(email)}?switch`);

  const organization = page.locator("details").filter({
    has: page.getByRole("heading", { name: "Consultorio" }),
  });
  await expect(organization.getByText("Tu rol: Administrador")).toBeVisible();
  await expect(organization.getByRole("listitem")).toHaveCount(1);
  await expect(
    organization.getByRole("listitem").getByRole("button", { name: "Entrar" }),
  ).toBeVisible();
  expect(
    await requestsFor(request, email, "/api/users/me/memberships"),
  ).toHaveLength(before.length + 1);
});

test("un administrador crea una organización: el modal se cierra y aparece en la lista", async ({
  page,
  request,
}) => {
  const email = uniqueEmail("crearorg");
  await finishOnboarding(page, email);
  await page.goto(`${selectPathOf(email)}?switch`);

  const dialog = await openCreateOrganization(page);
  await dialog.getByLabel("Nombre").fill("  Clínica Larco ");
  await dialog.getByRole("button", { name: "Crear" }).click();

  await expect(dialog).toBeHidden();
  await expect(
    page.getByRole("heading", { name: "Clínica Larco" }),
  ).toBeVisible();
  const created = await requestsFor(
    request,
    email,
    "/api/accounts/me/organizations",
  );
  expect(created.map((entry) => entry.body)).toEqual([
    { name: "Clínica Larco" },
  ]);
});

test("con un nombre que ya existe, el modal muestra el error bajo el campo y no se cierra", async ({
  page,
}) => {
  const email = uniqueEmail("orgrepetida");
  await finishOnboarding(page, email);
  await page.goto(`${selectPathOf(email)}?switch`);

  const dialog = await openCreateOrganization(page);
  await dialog.getByLabel("Nombre").fill("  CONSULTÓRIO ");
  await dialog.getByRole("button", { name: "Crear" }).click();

  await expect(dialog.getByText(DUPLICATED_NAME)).toBeVisible();
  await expect(dialog).toBeVisible();

  await page.keyboard.press("Escape");
  await page.reload();
  await expect(page.locator("details")).toHaveCount(1);
});

test("«Cerrar sesión» del menú revoca el refresh token, borra las cookies y lleva a /login", async ({
  page,
  context,
  request,
}) => {
  const email = uniqueEmail("salirmenu");
  await finishOnboarding(page, email);
  await page.goto(`${selectPathOf(email)}?switch`);

  await page.getByRole("button", { name: /^Tu cuenta:/ }).click();
  await page.getByRole("menuitem", { name: "Cerrar sesión" }).click();

  await page.waitForURL(/\/login$/);
  expect(await cookieNames(context, SESSION_COOKIES)).toEqual([]);
  expect(await cookieNames(context, RESOURCE_COOKIES)).toEqual([]);
  expect(await requestsFor(request, email, "/api/auth/sign-out")).toHaveLength(
    1,
  );
});
