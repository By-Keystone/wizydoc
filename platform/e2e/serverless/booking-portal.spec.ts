import { randomUUID } from "node:crypto";
import type { APIRequestContext, Page } from "@playwright/test";
import { FAKE_BACKEND_URL, SERVERLESS_PLATFORM_BASE_URL } from "../support/env";
import { expect, test } from "../support/test";

// El portal de reservas con `serverless`
// (docs/features/portal-reservas-serverless/plan.md). El id de la sede elige
// el caso en el falso backend: `abierta-*`, `cerrada-*`, `tope-*` o
// `sinmedicos-*`. Sin `booking-ui.ts`: importa la base del api viejo.

const CLOSED_MESSAGE =
  "Este consultorio no está recibiendo reservas en línea por ahora";

interface RecordedRequest {
  path: string;
  method: string;
  body?: {
    clinicId?: string;
    doctorUserId?: string;
    specialty?: string;
    date?: string;
    time?: string;
    visitorId?: string;
    patient?: { name?: string };
  };
}

const clinicOf = (scenario: string) => `${scenario}-${randomUUID()}`;

async function requestsOf(
  request: APIRequestContext,
  clinicId: string,
): Promise<RecordedRequest[]> {
  const response = await request.get(
    `${FAKE_BACKEND_URL}/__requests?email=${encodeURIComponent(clinicId)}`,
  );
  return response.json();
}

const missedBookingsOf = (recorded: RecordedRequest[]) =>
  recorded.filter(({ path }) => path.endsWith("/missed-bookings"));

const reservationsOf = (recorded: RecordedRequest[]) =>
  recorded.filter(({ path }) => path === "/api/booking/appointments");

async function openBooking(page: Page, clinicId: string) {
  await page.goto(`/clinic/${clinicId}/create-appointment`);
}

// Pediatría, su única médica, la semana siguiente (entera en el futuro) y el
// primer horario.
async function goToPatientStep(page: Page) {
  await page.getByRole("button", { name: "Pediatría", exact: true }).click();
  await page.getByRole("button", { name: "Siguiente", exact: true }).click();
  await expect(
    page.getByRole("heading", { level: 2, name: "Elige fecha y horario" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Semana siguiente" }).click();
  await page
    .getByRole("button", {
      name: /^(Lu|Ma|Mi|Ju|Vi|Sá|Do)\s*\d{1,2}$/,
      disabled: false,
    })
    .first()
    .click();
  await page.getByRole("button", { name: "09:00", exact: true }).click();
  await page.getByRole("button", { name: "Siguiente", exact: true }).click();
  await expect(
    page.getByRole("heading", { level: 2, name: "Tus datos" }),
  ).toBeVisible();
}

async function fillPatient(page: Page, name = "Camila") {
  await page.getByLabel("Nombre").fill(name);
  await page.getByLabel("Apellido").fill("Rivas");
  await page.getByLabel("N° de documento").fill("45678912");
  await page.getByLabel("Fecha de nacimiento").fill("1990-05-20");
  await page.getByLabel("Teléfono").fill("988888888");
  await page.getByLabel("Email").fill(`paciente-${randomUUID()}@example.com`);
  await page.getByRole("button", { name: "Confirmar reserva" }).click();
}

test("el paciente ve la sede, elige especialidad, médico y horario, y reserva con la sede, el médico, la fecha y la hora", async ({
  page,
  request,
}) => {
  const clinicId = clinicOf("abierta");
  await openBooking(page, clinicId);
  await expect(page.getByText("Sede Miraflores").first()).toBeVisible();

  await goToPatientStep(page);
  await fillPatient(page);

  await expect(
    page.getByRole("heading", { level: 2, name: "¡Cita reservada!" }),
  ).toBeVisible();
  const [reservation] = reservationsOf(await requestsOf(request, clinicId));
  expect(reservation.body).toMatchObject({
    clinicId,
    doctorUserId: "doc-ana",
    specialty: "Pediatría",
    time: "09:00",
    patient: { name: "Camila" },
  });
  expect(reservation.body?.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
});

test("un horario que el backend no devuelve no se ofrece", async ({ page }) => {
  await openBooking(page, clinicOf("abierta"));
  await page.getByRole("button", { name: "Pediatría", exact: true }).click();
  await page.getByRole("button", { name: "Siguiente", exact: true }).click();
  await page.getByRole("button", { name: "Semana siguiente" }).click();
  await page
    .getByRole("button", {
      name: /^(Lu|Ma|Mi|Ju|Vi|Sá|Do)\s*\d{1,2}$/,
      disabled: false,
    })
    .first()
    .click();

  await expect(page.getByRole("button", { name: /^\d{2}:\d{2}$/ })).toHaveText([
    "09:00",
    "10:00",
  ]);
});

test("si el backend responde un error de validación, el paciente ve su mensaje en el paso de sus datos", async ({
  page,
}) => {
  await openBooking(page, clinicOf("abierta"));
  await goToPatientStep(page);

  await fillPatient(page, "Rechazado");

  await expect(page.getByText("Revisa tu fecha de nacimiento")).toBeVisible();
  await expect(
    page.getByRole("heading", { level: 2, name: "Tus datos" }),
  ).toBeVisible();
});

test("con el link cerrado, el paciente ve el aviso y el contacto de la sede, y se manda una reserva perdida con un visitorId", async ({
  page,
  request,
}) => {
  const clinicId = clinicOf("cerrada");
  await openBooking(page, clinicId);

  await expect(page.getByText(CLOSED_MESSAGE)).toBeVisible();
  await expect(page.getByText(/987 654 321/)).toBeVisible();
  await expect
    .poll(async () => missedBookingsOf(await requestsOf(request, clinicId)))
    .toHaveLength(1);
  const [missed] = missedBookingsOf(await requestsOf(request, clinicId));
  expect(missed.body?.visitorId).toMatch(/^[A-Za-z0-9_-]{16,64}$/);
});

test("si reservar responde BOOKING_CLOSED, el paciente ve la página cerrada y no se manda otra reserva perdida", async ({
  page,
  request,
}) => {
  const clinicId = clinicOf("tope");
  await openBooking(page, clinicId);
  await goToPatientStep(page);

  await fillPatient(page);

  await expect(page.getByText(CLOSED_MESSAGE)).toBeVisible();
  const recorded = await requestsOf(request, clinicId);
  expect(reservationsOf(recorded)[0].body?.visitorId).toMatch(
    /^[A-Za-z0-9_-]{16,64}$/,
  );
  // Da tiempo a que la página cerrada llame si fuera a hacerlo.
  await page.waitForTimeout(1_000);
  expect(missedBookingsOf(await requestsOf(request, clinicId))).toHaveLength(0);
});

test("dos visitas del mismo navegador mandan el mismo visitorId", async ({
  page,
  request,
}) => {
  const first = clinicOf("cerrada");
  const second = clinicOf("cerrada");

  // Dos sedes: la marca diaria del navegador es por sede, así que las dos
  // visitas llegan al backend.
  await openBooking(page, first);
  await expect
    .poll(async () => missedBookingsOf(await requestsOf(request, first)))
    .toHaveLength(1);
  await openBooking(page, second);
  await expect
    .poll(async () => missedBookingsOf(await requestsOf(request, second)))
    .toHaveLength(1);

  const [firstVisit] = missedBookingsOf(await requestsOf(request, first));
  const [secondVisit] = missedBookingsOf(await requestsOf(request, second));
  expect(secondVisit.body?.visitorId).toBe(firstVisit.body?.visitorId);
});

test("con sesión de WizyDoc, abrir el link cerrado no manda reserva perdida y reservar va sin visitorId", async ({
  context,
  page,
  request,
}) => {
  // Sólo el refresh token, como tras una hora sin usar el panel: el portal es
  // público y no valida la sesión, sólo mira si existe.
  await context.addCookies([
    {
      name: "session_refresh_token",
      value: "token-del-personal",
      url: SERVERLESS_PLATFORM_BASE_URL,
    },
  ]);
  const closed = clinicOf("cerrada");
  const full = clinicOf("tope");

  await openBooking(page, closed);
  await expect(page.getByText(CLOSED_MESSAGE)).toBeVisible();
  await openBooking(page, full);
  await goToPatientStep(page);
  await fillPatient(page);
  await expect(page.getByText(CLOSED_MESSAGE)).toBeVisible();

  await page.waitForTimeout(1_000);
  expect(missedBookingsOf(await requestsOf(request, closed))).toHaveLength(0);
  const [reservation] = reservationsOf(await requestsOf(request, full));
  expect(reservation.body?.visitorId).toBeUndefined();
});

test("una sede sin médicos que reciban reservas muestra el mensaje de hoy", async ({
  page,
}) => {
  await openBooking(page, clinicOf("sinmedicos"));

  await expect(
    page.getByText(
      "Esta sede todavía no tiene médicos disponibles para reservar citas.",
    ),
  ).toBeVisible();
});
