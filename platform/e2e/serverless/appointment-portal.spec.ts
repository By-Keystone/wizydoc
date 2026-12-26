import { randomBytes } from "node:crypto";
import type { APIRequestContext, Page } from "@playwright/test";
import { FAKE_BACKEND_URL } from "../support/env";
import { expect, test } from "../support/test";

// La página del link con `serverless` (docs/features/autogestion-serverless).
// Las citas las crea el falso backend con `/__appointment`. Sin
// `booking-ui.ts`: importa la base del api viejo.

const MOBILE_VIEWPORT = { width: 375, height: 812 };
// La IP que pondría el borde de Vercel: una IPv6 de un /64.
const BROWSER_IP = "2001:db8:1:2:aaaa:bbbb:cccc:dddd";
const BROWSER_NETWORK = "2001:db8:1:2::";
const CLINIC_ID = "clinic-autogestion";
const DEADLINE_MESSAGE =
  "Ya no puedes cambiar esta cita desde este enlace porque faltan menos de 12 horas.";
const WEEKDAY_BUTTON_NAME = /^(Lu|Ma|Mi|Ju|Vi|Sá|Do)\s*\d{1,2}$/;
const TIME_SLOT_BUTTON_NAME = /^\d{2}:\d{2}$/;

test.use({
  viewport: MOBILE_VIEWPORT,
  extraHTTPHeaders: { "x-real-ip": BROWSER_IP },
});

const DAY_MS = 86_400_000;
const limaDate = (instant: Date) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "America/Lima" }).format(
    instant,
  );
const limaDateInDays = (days: number) =>
  limaDate(new Date(Date.now() + days * DAY_MS));

// El lunes de dentro de dos semanas, el primer día que se ve tras pasar dos
// veces de semana. Siempre a más de 12 horas, a cualquier hora que corra la
// prueba: sus 9:00 se ofrecen.
function mondayInTwoWeeks(): string {
  const today = new Date(`${limaDate(new Date())}T12:00:00Z`);
  const daysSinceMonday = (today.getUTCDay() + 6) % 7;
  return limaDate(new Date(today.getTime() + (14 - daysSinceMonday) * DAY_MS));
}

const newToken = () =>
  `01${randomBytes(12).toString("hex").toUpperCase().slice(0, 24)}.${randomBytes(32).toString("base64url")}`;

async function seedAppointment(
  request: APIRequestContext,
  fields: Record<string, unknown> = {},
): Promise<string> {
  const token = newToken();
  await request.post(`${FAKE_BACKEND_URL}/__appointment`, {
    data: { token, date: limaDateInDays(3), time: "10:00", ...fields },
  });
  return token;
}

async function stored(request: APIRequestContext, token: string) {
  const response = await request.get(
    `${FAKE_BACKEND_URL}/__appointment?token=${encodeURIComponent(token)}`,
  );
  return response.json();
}

async function pickSlot(page: Page) {
  await page.getByRole("button", { name: "Semana siguiente" }).click();
  await page.getByRole("button", { name: "Semana siguiente" }).click();
  await page
    .getByRole("button", { name: WEEKDAY_BUTTON_NAME, disabled: false })
    .first()
    .click();
  await page
    .getByRole("button", { name: TIME_SLOT_BUTTON_NAME })
    .first()
    .click();
}

async function reschedule(page: Page) {
  await page.getByRole("button", { name: "Reprogramar" }).click();
  await expect(
    page.getByRole("heading", { name: "Elige fecha y horario" }),
  ).toBeVisible();
  await pickSlot(page);
  await page.getByRole("button", { name: "Siguiente", exact: true }).click();
  await page.getByRole("button", { name: "Confirmar cambio" }).click();
}

test("con el link se ve la cita (sede, médico, fecha), con «Hola» sin nombre", async ({
  page,
  request,
}) => {
  const token = await seedAppointment(request);

  await page.goto(`/appointment/manage/${token}`);

  await expect(
    page.getByRole("heading", { name: "Hola", exact: true }),
  ).toBeVisible();
  await expect(page.getByText("Sede Miraflores")).toBeVisible();
  await expect(page.getByText("Dra. Ana Rojas")).toBeVisible();
  await expect(page.getByText("Hola,")).toHaveCount(0);
});

test("cancelar con un motivo muestra «Tu cita está cancelada» y «Reservar otro horario» lleva al portal de la sede", async ({
  page,
  request,
}) => {
  const token = await seedAppointment(request);
  await page.goto(`/appointment/manage/${token}`);

  await page.getByRole("button", { name: "Cancelar cita" }).click();
  await page.getByText("Ya no necesito la cita").click();
  await page.getByRole("button", { name: "Sí, cancelar" }).click();

  await expect(
    page.getByRole("heading", { name: "Tu cita está cancelada" }),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Reservar otro horario" }),
  ).toHaveAttribute("href", `/clinic/${CLINIC_ID}/create-appointment`);
  expect((await stored(request, token)).status).toBe("CANCELLED");
});

test("reprogramar a un horario libre muestra la cita nueva; después ya no se ofrece reprogramar", async ({
  page,
  request,
}) => {
  const token = await seedAppointment(request);
  await page.goto(`/appointment/manage/${token}`);

  await reschedule(page);

  await expect(
    page.getByRole("heading", { name: "Listo, tu cita cambió" }),
  ).toBeVisible();
  expect(await stored(request, token)).toMatchObject({
    date: mondayInTwoWeeks(),
    time: "09:00",
    rescheduleCount: 1,
  });
  await page.goto(`/appointment/manage/${token}`);
  await expect(
    page.getByRole("button", { name: "Reprogramar" }),
  ).toBeDisabled();
});

test("si otro paciente toma el horario mientras se reprograma, se ve «Otro paciente acaba de tomar el horario…» y se puede elegir otro", async ({
  page,
  request,
}) => {
  const token = await seedAppointment(request, {
    takenSlots: [`${mondayInTwoWeeks()}T09:00`],
  });
  await page.goto(`/appointment/manage/${token}`);

  await reschedule(page);

  await expect(
    page.getByText(
      /^Otro paciente acaba de tomar el horario del .+, 09:00\. Elige otro\.$/,
    ),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Elige fecha y horario" }),
  ).toBeVisible();
  expect((await stored(request, token)).rescheduleCount).toBe(0);
});

test("un link inventado, o de una cuenta en Gratis, muestra «Este enlace ya no está disponible»", async ({
  page,
  request,
}) => {
  const freeToken = await seedAppointment(request, { plan: "FREE" });

  for (const token of [newToken(), freeToken]) {
    await page.goto(`/appointment/manage/${token}`);
    await expect(
      page.getByRole("heading", { name: "Este enlace ya no está disponible" }),
    ).toBeVisible();
  }
});

test("a menos de 12 horas, la página dice que ya no se puede cambiar la cita desde el link", async ({
  page,
  request,
}) => {
  // Mañana temprano ya no está a 12 horas a cualquier hora que corra la
  // prueba, salvo justo antes de medianoche: mejor dentro de una hora.
  const inAnHour = new Date(Date.now() + 3_600_000);
  const time = new Intl.DateTimeFormat("en-GB", {
    timeZone: "America/Lima",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(inAnHour);
  const token = await seedAppointment(request, {
    date: limaDate(inAnHour),
    time,
  });

  await page.goto(`/appointment/manage/${token}`);

  await expect(page.getByText(DEADLINE_MESSAGE)).toBeVisible();
  await expect(page.getByRole("button", { name: "Cancelar cita" })).toHaveCount(
    0,
  );
});

test("cada llamada del link llega al backend con la IP del navegador; una IPv6, como la dirección de su red /64", async ({
  page,
  request,
}) => {
  const token = await seedAppointment(request);
  await page.goto(`/appointment/manage/${token}`);

  // También las de las acciones, que van por el servidor de platform.
  await reschedule(page);
  await expect(
    page.getByRole("heading", { name: "Listo, tu cita cambió" }),
  ).toBeVisible();
  expect((await stored(request, token)).ipByRoute).toEqual({
    "/": BROWSER_NETWORK,
    "/has-slots": BROWSER_NETWORK,
    "/slots": BROWSER_NETWORK,
    "/reschedule": BROWSER_NETWORK,
  });
});
