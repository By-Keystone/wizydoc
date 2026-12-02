import type { APIRequestContext, BrowserContext, Page } from "@playwright/test";
import { FAKE_BACKEND_URL } from "../support/env";
import { expect, test } from "../support/test";
import { uniqueEmail } from "../support/users";

const CORRECT_CODE = "482913";
const PASSWORD = "Consulta-Miraflores-2026";
const SESSION_COOKIES = [
  "session_id_token",
  "session_access_token",
  "session_refresh_token",
];

interface RecordedRequest {
  path: string;
  email: string;
  authorization?: string;
}

async function signUp(page: Page, email: string) {
  await page.goto("/register");
  await page.getByLabel("Correo electrónico", { exact: true }).fill(email);
  await page.getByRole("button", { name: "Continuar", exact: true }).click();
  await page
    .getByLabel("Código de 6 dígitos", { exact: true })
    .pressSequentially(CORRECT_CODE);
  await page.getByLabel("Contraseña", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Crear cuenta", exact: true }).click();
  await page.waitForURL(/\/onboarding$/);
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

async function cookieValue(context: BrowserContext, name: string) {
  return (await context.cookies()).find((cookie) => cookie.name === name)
    ?.value;
}

// Simula que la cookie del ID token venció: el navegador ya no la manda.
const expireIdToken = (context: BrowserContext) =>
  context.clearCookies({ name: "session_id_token" });

test("quien termina el registro se queda en /onboarding, y platform lee /api/me con el ID token sin Bearer", async ({
  page,
  context,
  request,
}) => {
  const email = uniqueEmail("sesion");
  await signUp(page, email);

  await page.reload();
  expect(new URL(page.url()).pathname).toBe("/onboarding");

  const idToken = await cookieValue(context, "session_id_token");
  const meRequests = await requestsFor(request, email, "/api/me");
  expect(meRequests.length).toBeGreaterThan(0);
  for (const meRequest of meRequests) {
    expect(meRequest.authorization).toBe(idToken);
  }
});

test("sin la cookie del ID token y con el refresh token vigente, la sesión se renueva sin pedir la contraseña", async ({
  page,
  context,
  request,
}) => {
  const email = uniqueEmail("renueva");
  await signUp(page, email);
  const previousIdToken = await cookieValue(context, "session_id_token");

  await expireIdToken(context);
  await page.goto("/onboarding");

  expect(new URL(page.url()).pathname).toBe("/onboarding");
  const renewedIdToken = await cookieValue(context, "session_id_token");
  expect(renewedIdToken).toBeDefined();
  expect(renewedIdToken).not.toBe(previousIdToken);
  expect(
    await requestsFor(request, email, "/api/auth/token/refresh"),
  ).toHaveLength(1);
  const meRequests = await requestsFor(request, email, "/api/me");
  expect(meRequests.at(-1)?.authorization).toBe(renewedIdToken);
});

test("con el refresh token vencido o revocado, la siguiente navegación lleva a /login y borra las cookies de la sesión", async ({
  page,
  context,
  request,
}) => {
  const email = uniqueEmail("revocada");
  await signUp(page, email);

  await request.post(`${FAKE_BACKEND_URL}/__revoke`, { data: { email } });
  await expireIdToken(context);
  await page.goto("/onboarding");

  await expect(page).toHaveURL(/\/login\?callbackUrl=%2Fonboarding$/);
  for (const name of SESSION_COOKIES) {
    expect(await cookieValue(context, name)).toBeUndefined();
  }
});

test("sin sesión, una ruta privada lleva a /login con su callbackUrl", async ({
  page,
}) => {
  await page.goto("/onboarding");

  await expect(page).toHaveURL(/\/login\?callbackUrl=%2Fonboarding$/);
});
