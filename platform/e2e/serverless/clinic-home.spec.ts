import type { APIRequestContext, Page } from "@playwright/test";
import { FAKE_BACKEND_URL } from "../support/env";
import { reachScheduleStepServerless } from "../support/serverless-sign-up";
import { expect, test } from "../support/test";
import { uniqueEmail } from "../support/users";

// Inicio de la sede con `serverless`, primera parte: el uso del mes
// (docs/features/inicio-sede-uso-mes/plan.md). En el falso backend, el correo
// elige el caso: `medico` entra como médico sin `ADMIN` y `tope` llegó al tope
// del mes, con 3 reservas perdidas.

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
  // Sin horario no aparece en el link: ve «Copiar link» y la tarjeta (D-4).
  await finishOnboarding(page, email, "Lo hago después");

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
  // El contacto de la sede todavía no se guarda en el backend nuevo (D-4).
  await expect(
    page.getByRole("button", { name: /Agregar número/ }),
  ).toHaveCount(0);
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

test("las métricas y las citas de hoy no se muestran", async ({ page }) => {
  const email = uniqueEmail("iniciosedesinmetricas");
  await finishOnboarding(page, email, "Guardar horario");

  await openClinicHome(page, email);

  // «Citas de hoy» es la tarjeta de las métricas y el título de la lista.
  await expect(page.getByText("Citas de hoy")).toHaveCount(0);
});
