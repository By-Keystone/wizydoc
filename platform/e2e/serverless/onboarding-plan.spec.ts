import type { APIRequestContext, Page } from "@playwright/test";
import { FAKE_BACKEND_URL } from "../support/env";
import { reachPlanStepServerless } from "../support/serverless-sign-up";
import { expect, test } from "../support/test";
import { uniqueEmail } from "../support/users";

const PLAN_ERROR = "No pudimos guardar tu plan. Intenta de nuevo.";
const PHONE_WIDTH = 375;

interface RecordedRequest {
  path: string;
  body?: Record<string, unknown>;
}

async function planRequestsFor(
  request: APIRequestContext,
  email: string,
): Promise<RecordedRequest[]> {
  const response = await request.get(
    `${FAKE_BACKEND_URL}/__requests?email=${encodeURIComponent(email)}`,
  );
  const recorded: RecordedRequest[] = await response.json();
  return recorded.filter(
    (entry) => entry.path === "/api/accounts/me/subscription",
  );
}

const planOption = (page: Page, name: string) =>
  page.getByRole("radio", { name, exact: true });

// Mientras «Tu consultorio» no tenga su parte, el paso CLINIC (y SCHEDULE)
// muestra el formulario de primer-uso, con este título.
const clinicHeading = (page: Page) =>
  page.getByRole("heading", { name: "Tu consultorio" });

test("después de «Tus datos» se ve «Tu plan» con «Paso 2 de 4», Gratis elegido y los otros tres deshabilitados", async ({
  page,
}) => {
  await reachPlanStepServerless(page, uniqueEmail("plan"));

  await expect(page.getByText("Paso 2 de 4")).toBeVisible();
  await expect(planOption(page, "Gratis")).toBeChecked();
  for (const name of ["Consultorio", "Clínica", "Red"]) {
    await expect(planOption(page, name)).toBeDisabled();
  }
  await expect(
    page.getByText("Durante la beta, todas las cuentas empiezan en Gratis"),
  ).toBeVisible();
});

test("«Continuar» guarda Gratis y lleva al paso siguiente", async ({
  page,
  request,
}) => {
  const email = uniqueEmail("planok");
  await reachPlanStepServerless(page, email);

  await page.getByRole("button", { name: "Continuar", exact: true }).click();

  await expect(clinicHeading(page)).toBeVisible();
  const requests = await planRequestsFor(request, email);
  expect(requests).toHaveLength(1);
  expect(requests[0].body).toEqual({ plan: "FREE" });
});

test("si el backend falla, muestra el error y sigue en «Tu plan»", async ({
  page,
}) => {
  await reachPlanStepServerless(page, uniqueEmail("planfalla"), {
    givenName: "FallaPlan",
  });

  await page.getByRole("button", { name: "Continuar", exact: true }).click();

  await expect(page.getByText(PLAN_ERROR)).toBeVisible();
  await expect(page.getByRole("heading", { name: "Tu plan" })).toBeVisible();
});

test("«Atrás» muestra «Tus datos» con lo guardado, con el país del celular, y al continuar vuelve a «Tu plan»", async ({
  page,
}) => {
  // Colombia y «Dra.», distintos de los valores por defecto, para que la
  // prueba falle si no se llenan con lo guardado.
  await reachPlanStepServerless(page, uniqueEmail("atras"), {
    treatment: "Dra.",
    countryCode: "+57",
    phone: "300 123 4567",
  });

  await page.getByRole("link", { name: "Atrás" }).click();

  await expect(page.getByRole("heading", { name: "Tus datos" })).toBeVisible();
  await expect(page.getByText("Paso 1 de 4")).toBeVisible();
  await expect(page.getByLabel("Tratamiento")).toHaveValue("DRA");
  await expect(page.getByLabel("Nombre", { exact: true })).toHaveValue("Ana");
  await expect(page.getByLabel("Apellido", { exact: true })).toHaveValue(
    "Pérez",
  );
  await expect(page.getByLabel("Código de país")).toHaveValue("+57");
  await expect(page.getByLabel("Celular", { exact: true })).toHaveValue(
    "3001234567",
  );
  await expect(page.getByText("Así te verán tus pacientes:")).toContainText(
    "Dra. Ana Pérez",
  );

  await page.getByRole("button", { name: "Continuar", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Tu plan" })).toBeVisible();
});

test("en el paso del consultorio, /onboarding?paso=datos todavía muestra «Tus datos»", async ({
  page,
}) => {
  await reachPlanStepServerless(page, uniqueEmail("pasoclinic"));
  await page.getByRole("button", { name: "Continuar", exact: true }).click();
  await expect(clinicHeading(page)).toBeVisible();

  await page.goto("/onboarding?paso=datos");

  await expect(page.getByRole("heading", { name: "Tus datos" })).toBeVisible();
});

test("con el consultorio ya creado, /onboarding?paso=datos no muestra «Tus datos»", async ({
  page,
  request,
}) => {
  const email = uniqueEmail("pasodatos");
  await reachPlanStepServerless(page, email);
  await page.getByRole("button", { name: "Continuar", exact: true }).click();
  await expect(clinicHeading(page)).toBeVisible();
  await request.post(`${FAKE_BACKEND_URL}/__clinic`, { data: { email } });

  await page.goto("/onboarding?paso=datos");

  await expect(clinicHeading(page)).toBeVisible();
  await expect(page.getByRole("heading", { name: "Tus datos" })).toBeHidden();
});

test("a 375 px los planes van uno debajo del otro, sin desplazamiento horizontal", async ({
  page,
}) => {
  await page.setViewportSize({ width: PHONE_WIDTH, height: 900 });
  await reachPlanStepServerless(page, uniqueEmail("planmovil"));

  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
  const free = await planOption(page, "Gratis").boundingBox();
  const consultorio = await planOption(page, "Consultorio").boundingBox();
  expect(consultorio?.y ?? 0).toBeGreaterThan(free?.y ?? 0);
  expect(consultorio?.x).toBeCloseTo(free?.x ?? 0, 0);
});
