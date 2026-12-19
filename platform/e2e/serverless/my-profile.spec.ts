import type { APIRequestContext, Page } from "@playwright/test";
import { FAKE_BACKEND_URL } from "../support/env";
import {
  reachScheduleStepServerless,
  SERVERLESS_PASSWORD,
} from "../support/serverless-sign-up";
import { expect, test } from "../support/test";
import { uniqueEmail } from "../support/users";

// «Mi perfil» con `serverless` (docs/features/especialidades-serverless/plan.md,
// parte 3). La sede del onboarding es «Sede Miraflores», con «Pediatría».
// Con `medico` en el correo, el médico invitado sólo a la sede.

const CLINIC = "Sede Miraflores";
const NEW_PASSWORD = "Consulta-Barranco-2027";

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

async function openProfile(page: Page, email: string) {
  await page.goto(`/account/account-${email}/clinic/clinic-${email}/me`);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
}

const whereYouWork = (page: Page) =>
  page.getByRole("region", { name: "Dónde atiendes", exact: true });
const personalData = (page: Page) =>
  page.getByRole("region", { name: "Datos personales", exact: true });

test("el dueño ve «Mi perfil» con sus datos y su sede con su especialidad; la cambia por otras de la lista y al volver siguen ahí", async ({
  page,
}) => {
  const email = uniqueEmail("perfilsede");
  await finishOnboarding(page, email);

  await openProfile(page, email);
  await expect(
    page.getByRole("heading", { level: 1, name: "Ana Pérez" }),
  ).toBeVisible();
  await expect(whereYouWork(page).getByText(CLINIC)).toBeVisible();
  await expect(whereYouWork(page).getByText("Pediatría")).toBeVisible();

  await page
    .getByRole("button", { name: `Editar especialidades de ${CLINIC}` })
    .click();
  const search = page.getByLabel(`Especialidades en ${CLINIC}`, {
    exact: true,
  });
  // La lista es fija: no se ofrece crear una especialidad.
  await search.fill("Odonto");
  await expect(page.getByRole("button", { name: /Crear/ })).toHaveCount(0);
  await search.fill("Derma");
  await page.getByRole("button", { name: "Dermatología", exact: true }).click();
  await page.getByRole("button", { name: "Quitar Pediatría" }).click();
  await page.getByRole("button", { name: "Guardar especialidades" }).click();
  await expect(
    page.getByText("Guardamos tus especialidades.").first(),
  ).toBeVisible();
  // Sin recargar, la tarjeta ya muestra las nuevas.
  await expect(whereYouWork(page).getByText("Dermatología")).toBeVisible();
  await expect(whereYouWork(page).getByText("Pediatría")).toHaveCount(0);

  await openProfile(page, email);
  await expect(whereYouWork(page).getByText("Dermatología")).toBeVisible();
  await expect(whereYouWork(page).getByText("Pediatría")).toHaveCount(0);
});

test("un médico invitado sólo a la sede ve sus especialidades sin poder cambiarlas", async ({
  page,
}) => {
  const email = uniqueEmail("perfilmedico");
  await finishOnboarding(page, email);

  await openProfile(page, email);

  await expect(whereYouWork(page).getByText("Pediatría")).toBeVisible();
  await expect(
    page.getByRole("button", { name: `Editar especialidades de ${CLINIC}` }),
  ).toHaveCount(0);
});

test("el dueño cambia sus datos en «Tus datos» y al volver siguen ahí", async ({
  page,
}) => {
  const email = uniqueEmail("perfildatos");
  await finishOnboarding(page, email);
  await openProfile(page, email);

  await personalData(page)
    .getByRole("button", { name: /Editar/ })
    .click();
  await personalData(page)
    .getByLabel("Nombre", { exact: true })
    .fill("Ana María");
  await personalData(page)
    .getByRole("button", { name: "Guardar cambios" })
    .click();
  await expect(page.getByText("Guardamos tus datos.").first()).toBeVisible();

  await openProfile(page, email);
  await expect(
    page.getByRole("heading", { level: 1, name: "Ana María Pérez" }),
  ).toBeVisible();
});

async function backendRequests(
  request: APIRequestContext,
  email: string,
  path: string,
) {
  const response = await request.get(
    `${FAKE_BACKEND_URL}/__requests?email=${encodeURIComponent(email)}`,
  );
  const recorded: { path: string; body?: unknown }[] = await response.json();
  return recorded.filter((entry) => entry.path === path);
}

const passwordCard = (page: Page) =>
  page.getByRole("region", { name: "Contraseña", exact: true });

async function submitPasswordChange(
  page: Page,
  currentPassword: string,
  newPassword: string,
) {
  await passwordCard(page)
    .getByRole("button", { name: "Cambiar contraseña" })
    .click();
  await page
    .getByLabel("Contraseña actual", { exact: true })
    .fill(currentPassword);
  await page.getByLabel("Contraseña nueva", { exact: true }).fill(newPassword);
  await passwordCard(page)
    .getByRole("button", { name: "Cambiar contraseña" })
    .click();
}

test("con la contraseña actual correcta y una nueva válida, cambia la contraseña y la sesión de este dispositivo sigue abierta", async ({
  page,
  request,
}) => {
  const email = uniqueEmail("perfilclave");
  await finishOnboarding(page, email);
  await openProfile(page, email);

  await submitPasswordChange(page, SERVERLESS_PASSWORD, NEW_PASSWORD);

  await expect(
    page
      .getByText(
        "Cambiaste tu contraseña. Cerramos tu sesión en tus otros dispositivos.",
      )
      .first(),
  ).toBeVisible();
  const recorded = await backendRequests(
    request,
    email,
    "/api/users/me/password",
  );
  expect(recorded.map(({ body }) => body)).toEqual([
    { currentPassword: SERVERLESS_PASSWORD, newPassword: NEW_PASSWORD },
  ]);
  // El backend revocó la sesión anterior: «Mi perfil» sólo carga si platform
  // guardó la nueva.
  await openProfile(page, email);
  await expect(page).toHaveURL(/\/me$/);
  await expect(passwordCard(page)).toBeVisible();
});

test("con la contraseña actual incorrecta, lo dice bajo «Contraseña actual» y el formulario sigue abierto", async ({
  page,
}) => {
  const email = uniqueEmail("perfilclave");
  await finishOnboarding(page, email);
  await openProfile(page, email);

  await submitPasswordChange(page, "otra-contraseña", NEW_PASSWORD);

  await expect(
    passwordCard(page).getByText("La contraseña actual no es correcta."),
  ).toBeVisible();
  await expect(
    page.getByLabel("Contraseña nueva", { exact: true }),
  ).toBeVisible();
});

test("«Mi perfil» muestra «Contraseña»", async ({ page }) => {
  const email = uniqueEmail("perfilclave");
  await finishOnboarding(page, email);

  await openProfile(page, email);

  await expect(passwordCard(page)).toBeVisible();
});
