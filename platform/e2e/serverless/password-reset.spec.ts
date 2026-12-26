import type { APIRequestContext, Page } from "@playwright/test";
import { FAKE_BACKEND_URL } from "../support/env";
import {
  reachScheduleStepServerless,
  SERVERLESS_PASSWORD,
} from "../support/serverless-sign-up";
import { expect, test } from "../support/test";
import { uniqueEmail } from "../support/users";

// docs/features/recuperar-contrasena-serverless: «¿Olvidaste tu contraseña?» y
// «Crea tu contraseña nueva» contra backend-infra. Con `limite` al principio
// del correo, el falso backend responde 429.

const NEW_PASSWORD = "Consulta-Barranco-2027";

async function lastResetToken(request: APIRequestContext, email: string) {
  const response = await request.get(
    `${FAKE_BACKEND_URL}/__requests?email=${encodeURIComponent(email)}`,
  );
  const recorded: { path: string; token?: string }[] = await response.json();
  return recorded
    .filter(({ path }) => path === "/api/auth/password-reset")
    .at(-1)?.token;
}

async function requestLink(page: Page, email: string) {
  await page.goto("/forgot-password");
  await page.getByLabel("Correo electrónico").fill(email);
  await page.getByRole("button", { name: "Enviar enlace" }).click();
}

// El token se lee cuando el pedido ya terminó.
async function requestLinkAndWait(page: Page, email: string) {
  await requestLink(page, email);
  await expect(
    page.getByRole("heading", { name: "Revisa tu correo" }),
  ).toBeVisible();
}

async function withAccount(page: Page, prefix: string) {
  const email = uniqueEmail(prefix);
  await reachScheduleStepServerless(page, email);
  // Quien olvidó su contraseña no tiene sesión.
  await page.context().clearCookies();
  return email;
}

async function signIn(page: Page, email: string, password: string) {
  await page.goto("/login");
  await page.getByLabel("Correo electrónico").fill(email);
  await page.getByLabel("Contraseña", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Iniciar sesión" }).click();
}

test("pedir el enlace con un correo muestra «Revisa tu correo», tenga o no cuenta", async ({
  page,
  request,
}) => {
  const email = await withAccount(page, "recuperaconcuenta");
  await requestLink(page, email);
  await expect(
    page.getByRole("heading", { name: "Revisa tu correo" }),
  ).toBeVisible();
  expect(await lastResetToken(request, email)).toBeTruthy();

  const withoutAccount = uniqueEmail("recuperasincuenta");
  await requestLink(page, withoutAccount);
  await expect(
    page.getByRole("heading", { name: "Revisa tu correo" }),
  ).toBeVisible();
  expect(await lastResetToken(request, withoutAccount)).toBeUndefined();
});

test("con el enlace, crear la contraseña nueva lleva a /login?reset=ok, y después se entra con la nueva y no con la anterior", async ({
  page,
  request,
}) => {
  const email = await withAccount(page, "recuperaenlace");
  await requestLinkAndWait(page, email);
  const token = await lastResetToken(request, email);
  expect(token).toBeTruthy();

  await page.goto(`/reset-password#token=${token}`);
  await page.getByLabel("Contraseña nueva", { exact: true }).fill(NEW_PASSWORD);
  await page.getByRole("button", { name: "Guardar contraseña" }).click();

  await expect(page).toHaveURL(/\/login\?reset=ok$/);
  await signIn(page, email, SERVERLESS_PASSWORD);
  await expect(
    page.getByText("El correo o la contraseña no son correctos."),
  ).toBeVisible();
  await signIn(page, email, NEW_PASSWORD);
  await expect(page).not.toHaveURL(/\/login/);
});

test("un enlace usado o inventado muestra la pantalla de enlace vencido", async ({
  page,
  request,
}) => {
  const email = await withAccount(page, "recuperausado");
  await requestLinkAndWait(page, email);
  const token = await lastResetToken(request, email);
  await page.goto(`/reset-password#token=${token}`);
  await page.getByLabel("Contraseña nueva", { exact: true }).fill(NEW_PASSWORD);
  await page.getByRole("button", { name: "Guardar contraseña" }).click();
  await expect(page).toHaveURL(/\/login\?reset=ok$/);

  for (const link of [
    `/reset-password#token=${token}`,
    `/reset-password#token=01ARZ3NDEKTSV4RRFFQ69G5FAV.${"A".repeat(43)}`,
  ]) {
    // Otra carga: cambiar sólo el fragmento no vuelve a montar la página.
    await page.goto("about:blank");
    await page.goto(link);
    await page
      .getByLabel("Contraseña nueva", { exact: true })
      .fill(NEW_PASSWORD);
    await page.getByRole("button", { name: "Guardar contraseña" }).click();
    await expect(
      page.getByRole("heading", { name: "Este enlace ya no sirve" }),
    ).toBeVisible();
  }
  // Un token sin forma de token no llega al backend.
  await page.goto("about:blank");
  await page.goto("/reset-password#token=no-es-un-token");
  await expect(
    page.getByRole("heading", { name: "Este enlace ya no sirve" }),
  ).toBeVisible();
});

test("demasiados pedidos muestran «Hiciste varios pedidos seguidos…»", async ({
  page,
}) => {
  await requestLink(page, uniqueEmail("limitepedidos"));

  await expect(
    page.getByText(
      "Hiciste varios pedidos seguidos. Espera 10 minutos y vuelve a intentarlo.",
    ),
  ).toBeVisible();
});
