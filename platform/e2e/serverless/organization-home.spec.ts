import type { APIRequestContext, Page } from "@playwright/test";
import { FAKE_BACKEND_URL } from "../support/env";
import { reachScheduleStepServerless } from "../support/serverless-sign-up";
import { expect, test } from "../support/test";
import { uniqueEmail } from "../support/users";

// Inicio de la organización con `serverless`
// (docs/features/inicio-organizacion/plan.md).

async function finishOnboarding(
  page: Page,
  button: "Lo hago después" | "Guardar horario",
) {
  if (button === "Guardar horario") {
    await page.getByRole("button", { name: "Agregar rango" }).first().click();
  }
  await Promise.all([
    page.waitForResponse((candidate) =>
      (candidate.headers()["x-action-redirect"] ?? "").includes("/dashboard"),
    ),
    page.getByRole("button", { name: button }).click(),
  ]);
  // Termina la navegación a Inicio de la sede antes de seguir.
  await page.waitForURL(/\/dashboard$/);
}

async function membershipsRequests(
  request: APIRequestContext,
  email: string,
): Promise<number> {
  const response = await request.get(
    `${FAKE_BACKEND_URL}/__requests?email=${encodeURIComponent(email)}`,
  );
  const recorded: { path: string }[] = await response.json();
  return recorded.filter(({ path }) => path === "/api/users/me/memberships")
    .length;
}

const organizationHomeOf = (email: string) =>
  `/account/account-${email}/organization/org-${email}/dashboard`;

const statValue = (page: Page, label: string) =>
  page
    .getByRole("main")
    .getByText(label, { exact: true })
    .locator("xpath=preceding-sibling::p[1]");

test("el dueño que terminó el onboarding sin guardar horario ve «Sedes» en 1 y «Médicos» en 0", async ({
  page,
  request,
}) => {
  const email = uniqueEmail("iniciorg");
  await reachScheduleStepServerless(page, email);
  await finishOnboarding(page, "Lo hago después");
  const before = await membershipsRequests(request, email);

  await page.goto(organizationHomeOf(email));

  await expect(statValue(page, "Sedes")).toHaveText("1");
  await expect(statValue(page, "Médicos")).toHaveText("0");
  // El guard del layout y la página comparten la lista: un solo pedido.
  expect(await membershipsRequests(request, email)).toBe(before + 1);
});

test("si guardó su horario en el onboarding, ve «Médicos» en 1", async ({
  page,
}) => {
  const email = uniqueEmail("iniciorgmed");
  await reachScheduleStepServerless(page, email);
  await finishOnboarding(page, "Guardar horario");

  await page.goto(organizationHomeOf(email));

  await expect(statValue(page, "Médicos")).toHaveText("1");
});

test("Inicio muestra el saludo con el nombre de la organización", async ({
  page,
}) => {
  const email = uniqueEmail("iniciorgsaludo");
  await reachScheduleStepServerless(page, email);
  await finishOnboarding(page, "Lo hago después");

  await page.goto(organizationHomeOf(email));

  await expect(page.getByRole("heading", { name: /^Hola, / })).toBeVisible();
  await expect(
    page.getByText("Este es el panel de Consultorio."),
  ).toBeVisible();
});
