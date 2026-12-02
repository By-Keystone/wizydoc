import type { APIRequestContext, Page } from "@playwright/test";
import { FAKE_BACKEND_API_KEY, FAKE_BACKEND_URL } from "../support/env";
import { reachScheduleStepServerless } from "../support/serverless-sign-up";
import { expect, test } from "../support/test";
import { uniqueEmail } from "../support/users";

const EMPTY_SCHEDULE = "Agrega al menos un horario, o elige «Lo hago después».";
const SAVE_ERROR = "No pudimos guardar tu horario. Intenta de nuevo.";
const START_AFTER_END = "La hora de inicio debe ser anterior a la hora de fin";

interface RecordedRequest {
  path: string;
  clinicId?: string;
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

const saveButton = (page: Page) =>
  page.getByRole("button", { name: "Guardar horario" });
const skipButton = (page: Page) =>
  page.getByRole("button", { name: "Lo hago después" });
// Inicio de la sede. El panel todavía no funciona con `serverless` (D-21) y
// su página falla, así que se comprueba a dónde manda la action (la cabecera
// `x-action-redirect` de su respuesta), no lo que muestra.
async function finishAndReadRedirect(page: Page, button: () => Promise<void>) {
  const [response] = await Promise.all([
    page.waitForResponse(
      (candidate) =>
        candidate.request().method() === "POST" &&
        (candidate.headers()["x-action-redirect"] ?? "").includes("/dashboard"),
    ),
    button(),
  ]);
  return response.headers()["x-action-redirect"];
}

const dashboardPathOf = (email: string) =>
  `/account/account-${email}/clinic/clinic-${email}/dashboard`;

async function addMondaySlot(page: Page) {
  await page.getByRole("button", { name: "Agregar rango" }).first().click();
}

test("después de «Tu consultorio» se ve «Tu horario de atención» con «Paso 4 de 4 · Opcional» y el editor vacío", async ({
  page,
}) => {
  await reachScheduleStepServerless(page, uniqueEmail("horario"));

  await expect(
    page.getByRole("heading", { name: "Tu horario de atención" }),
  ).toBeVisible();
  await expect(page.getByText("Paso 4 de 4 · Opcional")).toBeVisible();
  await expect(page.getByText("Sin disponibilidad")).toHaveCount(7);
});

test("con un rango, «Guardar horario» lo guarda en la sede creada, termina y lleva a Inicio de esa sede", async ({
  page,
  request,
}) => {
  const email = uniqueEmail("horariook");
  await reachScheduleStepServerless(page, email);

  await addMondaySlot(page);
  const destination = await finishAndReadRedirect(page, () =>
    saveButton(page).click(),
  );

  expect(decodeURIComponent(destination ?? "")).toContain(
    dashboardPathOf(email),
  );
  // Como «Entrar» en /select: `/` y `/login` llevan después a esta sede.
  const cookies = await page.context().cookies();
  const cookieValue = (name: string) =>
    decodeURIComponent(
      cookies.find((cookie) => cookie.name === name)?.value ?? "",
    );
  expect(cookieValue("resource_id")).toBe(`clinic-${email}`);
  expect(cookieValue("resource_type")).toBe("CLINIC");
  const [saved] = await requestsFor(request, email, "PUT schedule");
  expect(saved.clinicId).toBe(`clinic-${email}`);
  expect(saved.body).toEqual({
    weeklySchedule: [{ dayOfWeek: 1, startTime: "09:00", endTime: "17:00" }],
  });
  expect(
    await requestsFor(request, email, "/api/users/me/onboarding/complete"),
  ).toHaveLength(1);
});

test("«Lo hago después» termina sin guardar horario y lleva a Inicio de la sede", async ({
  page,
  request,
}) => {
  const email = uniqueEmail("horariono");
  await reachScheduleStepServerless(page, email);

  const destination = await finishAndReadRedirect(page, () =>
    skipButton(page).click(),
  );

  expect(decodeURIComponent(destination ?? "")).toContain(
    dashboardPathOf(email),
  );
  expect(await requestsFor(request, email, "PUT schedule")).toEqual([]);
  expect(
    await requestsFor(request, email, "/api/users/me/onboarding/complete"),
  ).toHaveLength(1);
});

test("«Guardar horario» sin rangos, o con un rango que termina antes de empezar, muestra el mensaje y no llama al backend", async ({
  page,
  request,
}) => {
  const email = uniqueEmail("horariomal");
  await reachScheduleStepServerless(page, email);

  await saveButton(page).click();
  await expect(page.getByText(EMPTY_SCHEDULE)).toBeVisible();

  await addMondaySlot(page);
  await page.getByLabel("Hora de fin del lunes").fill("08:00");
  await saveButton(page).click();
  await expect(page.getByText(START_AFTER_END)).toBeVisible();

  expect(await requestsFor(request, email, "PUT schedule")).toEqual([]);
  expect(
    await requestsFor(request, email, "/api/users/me/onboarding/complete"),
  ).toEqual([]);
});

test("si guardar el horario falla, muestra el error y conserva lo elegido", async ({
  page,
}) => {
  await reachScheduleStepServerless(page, uniqueEmail("horariofalla"), {
    address: "FallaHorario",
  });

  await addMondaySlot(page);
  await saveButton(page).click();

  await expect(page.getByText(SAVE_ERROR)).toBeVisible();
  await expect(page.getByLabel("Hora de inicio del lunes")).toHaveValue(
    "09:00",
  );
  await expect(page.getByText("Paso 4 de 4 · Opcional")).toBeVisible();
});

test("quien cerró la app en este paso vuelve a él, con el horario que ya hubiera guardado", async ({
  page,
  request,
}) => {
  const email = uniqueEmail("horariovuelve");
  await reachScheduleStepServerless(page, email);
  // Guarda el horario sin terminar, como si terminar hubiera fallado.
  const idToken = (await page.context().cookies()).find(
    (cookie) => cookie.name === "session_id_token",
  )?.value;
  await request.put(
    `${FAKE_BACKEND_URL}/api/clinics/${encodeURIComponent(`clinic-${email}`)}/doctors/me/schedule`,
    {
      headers: {
        authorization: idToken ?? "",
        "x-api-key": FAKE_BACKEND_API_KEY,
      },
      data: {
        weeklySchedule: [
          { dayOfWeek: 2, startTime: "08:00", endTime: "12:00" },
        ],
      },
    },
  );

  await page.goto("/onboarding");

  await expect(page.getByText("Paso 4 de 4 · Opcional")).toBeVisible();
  await expect(page.getByLabel("Hora de inicio del martes")).toHaveValue(
    "08:00",
  );
});
