import type { BrowserContext, Page } from "@playwright/test";
import {
  SERVERLESS_PASSWORD,
  signUpServerless,
} from "../support/serverless-sign-up";
import { expect, test } from "../support/test";
import { uniqueEmail } from "../support/users";

const WRONG_CREDENTIALS_ERROR = "El correo o la contraseña no son correctos.";
const GENERIC_ERROR =
  "No pudimos iniciar sesión. Revisa tu conexión y vuelve a intentarlo.";
const SESSION_COOKIES = [
  "session_id_token",
  "session_access_token",
  "session_refresh_token",
];

async function sessionCookieNames(context: BrowserContext) {
  return (await context.cookies())
    .map((cookie) => cookie.name)
    .filter((name) => SESSION_COOKIES.includes(name))
    .sort();
}

async function signIn(page: Page, email: string, password: string) {
  await page.getByLabel("Correo electrónico", { exact: true }).fill(email);
  await page.getByLabel("Contraseña", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Iniciar sesión" }).click();
}

// Un usuario registrado y sin sesión, listo para iniciarla.
async function registeredWithoutSession(
  page: Page,
  context: BrowserContext,
  prefix: string,
) {
  const email = uniqueEmail(prefix);
  await signUpServerless(page, email);
  await context.clearCookies();
  return email;
}

test("iniciar sesión con los datos correctos guarda las tres cookies y lleva al onboarding si no lo terminó", async ({
  page,
  context,
}) => {
  const email = await registeredWithoutSession(page, context, "login");

  await page.goto("/login");
  // El `redirect()` de la action no debe verse como un error, ni un instante.
  const genericErrorShown = page
    .getByText(GENERIC_ERROR)
    .waitFor({ timeout: 0 })
    .then(() => true);
  await signIn(page, email, SERVERLESS_PASSWORD);

  await page.waitForURL(/\/onboarding$/);
  await page.waitForLoadState("networkidle");
  expect(await Promise.race([genericErrorShown, Promise.resolve(false)])).toBe(
    false,
  );
  expect(await sessionCookieNames(context)).toEqual(
    [...SESSION_COOKIES].sort(),
  );
});

test("con datos incorrectos muestra el error y no deja cookies de sesión", async ({
  page,
  context,
}) => {
  const email = await registeredWithoutSession(page, context, "loginmal");

  await page.goto("/login");
  await signIn(page, email, "otra-contrasena-1");

  await expect(page.getByText(WRONG_CREDENTIALS_ERROR)).toBeVisible();
  expect(new URL(page.url()).pathname).toBe("/login");
  expect(await sessionCookieNames(context)).toEqual([]);
});

test("con la sesión iniciada, /login no muestra el formulario", async ({
  page,
}) => {
  await signUpServerless(page, uniqueEmail("yalogueado"));

  await page.goto("/login");

  await page.waitForURL(/\/onboarding$/);
});

test("sin la cookie del ID token y con el refresh token vigente, /login renueva la sesión y no muestra el formulario", async ({
  page,
  context,
}) => {
  await signUpServerless(page, uniqueEmail("loginrenueva"));
  await context.clearCookies({ name: "session_id_token" });

  await page.goto("/login");

  await page.waitForURL(/\/onboarding$/);
});
