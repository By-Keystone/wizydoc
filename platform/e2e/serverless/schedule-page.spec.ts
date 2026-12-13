import type { APIRequestContext, Page } from "@playwright/test";
import { FAKE_BACKEND_URL } from "../support/env";
import { reachScheduleStepServerless } from "../support/serverless-sign-up";
import { expect, test } from "../support/test";
import { uniqueEmail } from "../support/users";

// «Mi Disponibilidad» con `serverless` (docs/features/horario-serverless/plan.md).

async function finishOnboarding(
  page: Page,
  email: string,
  button: "Lo hago después" | "Guardar horario",
) {
  await reachScheduleStepServerless(page, email);
  // El primer día, de 09:00 a 17:00.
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

async function openSchedulePage(page: Page, email: string) {
  await page.goto(
    `/account/account-${email}/clinic/clinic-${email}/profile/availability`,
  );
  await expect(
    page.getByRole("heading", { name: "Mi Disponibilidad" }),
  ).toBeVisible();
}

async function expectMondayFromNineToFive(page: Page) {
  await expect(page.locator('input[type="time"]')).toHaveCount(2);
  await expect(page.getByLabel("Hora de inicio del lunes")).toHaveValue(
    "09:00",
  );
  await expect(page.getByLabel("Hora de fin del lunes")).toHaveValue("17:00");
}

async function savedSchedules(request: APIRequestContext, email: string) {
  const response = await request.get(
    `${FAKE_BACKEND_URL}/__requests?email=${encodeURIComponent(email)}`,
  );
  const recorded: { path: string }[] = await response.json();
  return recorded.filter(({ path }) => path === "PUT schedule");
}

test("quien guardó su horario en el onboarding lo ve en «Mi Disponibilidad»", async ({
  page,
}) => {
  const email = uniqueEmail("horariosede");
  await finishOnboarding(page, email, "Guardar horario");

  await openSchedulePage(page, email);

  await expectMondayFromNineToFive(page);
});

test("quien no lo guardó ve el horario vacío, agrega un rango, guarda y al volver el rango sigue ahí", async ({
  page,
}) => {
  const email = uniqueEmail("horariosedenuevo");
  await finishOnboarding(page, email, "Lo hago después");

  await openSchedulePage(page, email);
  await expect(page.locator('input[type="time"]')).toHaveCount(0);
  await page.getByRole("button", { name: "Agregar rango" }).first().click();
  await page.getByRole("button", { name: "Guardar disponibilidad" }).click();

  await expect(
    page.getByText("Disponibilidad guardada correctamente"),
  ).toBeVisible();
  await openSchedulePage(page, email);
  await expectMondayFromNineToFive(page);
});

test("guardar un horario vacío muestra «Agrega al menos un horario.» y no llama al backend", async ({
  page,
  request,
}) => {
  const email = uniqueEmail("horariosedevacio");
  await finishOnboarding(page, email, "Lo hago después");

  await openSchedulePage(page, email);
  await page.getByRole("button", { name: "Guardar disponibilidad" }).click();

  await expect(page.getByText("Agrega al menos un horario.")).toBeVisible();
  expect(await savedSchedules(request, email)).toHaveLength(0);
});

test("sin sesión, guardar lleva al login", async ({ page, context }) => {
  const email = uniqueEmail("horariosedesesion");
  await finishOnboarding(page, email, "Guardar horario");
  await openSchedulePage(page, email);

  await context.clearCookies();
  await page.getByRole("button", { name: "Guardar disponibilidad" }).click();

  await page.waitForURL(/\/login/);
});
