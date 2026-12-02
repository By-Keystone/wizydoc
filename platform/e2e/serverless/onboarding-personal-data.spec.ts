import type { APIRequestContext, BrowserContext, Page } from "@playwright/test";
import { FAKE_BACKEND_URL } from "../support/env";
import { signUpServerless } from "../support/serverless-sign-up";
import { expect, test } from "../support/test";
import { uniqueEmail } from "../support/users";

const SESSION_COOKIES = [
  "session_id_token",
  "session_access_token",
  "session_refresh_token",
];
const SAVE_ERROR = "No pudimos guardar tus datos. Intenta de nuevo.";
const INVALID_PHONE = "Revisa el número: no es válido para ese país.";
const PHONE_WIDTH = 375;

interface RecordedRequest {
  path: string;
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

const saveRequestsFor = (request: APIRequestContext, email: string) =>
  requestsFor(request, email, "/api/users/me");

async function fillPersonalData(
  page: Page,
  data: {
    treatment?: string;
    givenName: string;
    familyName: string;
    phone: string;
  },
) {
  if (data.treatment) {
    await page
      .getByLabel("Tratamiento")
      .selectOption({ label: data.treatment });
  }
  await page.getByLabel("Nombre", { exact: true }).fill(data.givenName);
  await page.getByLabel("Apellido", { exact: true }).fill(data.familyName);
  await page.getByLabel("Celular", { exact: true }).fill(data.phone);
}

const continueButton = (page: Page) =>
  page.getByRole("button", { name: "Continuar", exact: true });

async function sessionCookieNames(context: BrowserContext) {
  return (await context.cookies())
    .map((cookie) => cookie.name)
    .filter((name) => SESSION_COOKIES.includes(name));
}

test("quien termina el registro ve «Tus datos» con «Paso 1 de 4»", async ({
  page,
}) => {
  await signUpServerless(page, uniqueEmail("datos"));

  await expect(page.getByRole("heading", { name: "Tus datos" })).toBeVisible();
  await expect(page.getByText("Paso 1 de 4")).toBeVisible();
});

test("con los datos válidos, «Continuar» guarda y lleva al paso siguiente, sin tratamiento manda null", async ({
  page,
  request,
}) => {
  const email = uniqueEmail("datosok");
  await signUpServerless(page, email);

  await fillPersonalData(page, {
    givenName: "Ana",
    familyName: "Pérez",
    phone: "987 654 321",
  });
  await continueButton(page).click();

  await expect(page.getByRole("heading", { name: "Tus datos" })).toBeHidden();
  const [saved] = await saveRequestsFor(request, email);
  expect(saved.body).toEqual({
    treatment: null,
    givenName: "Ana",
    familyName: "Pérez",
    phone: "+51987654321",
  });
});

test("con otro país de Sudamérica, el backend recibe el número con su código", async ({
  page,
  request,
}) => {
  const email = uniqueEmail("datosco");
  await signUpServerless(page, email);

  await page.getByLabel("Código de país").selectOption("+57");
  await fillPersonalData(page, {
    givenName: "Ana",
    familyName: "Pérez",
    phone: "300 123 4567",
  });
  await continueButton(page).click();

  await expect(page.getByRole("heading", { name: "Tus datos" })).toBeHidden();
  const [saved] = await saveRequestsFor(request, email);
  expect(saved.body?.phone).toBe("+573001234567");
});

test("el selector de país muestra sólo los diez países de Sudamérica, con Perú elegido", async ({
  page,
}) => {
  await signUpServerless(page, uniqueEmail("paises"));

  const country = page.getByLabel("Código de país");
  await expect(country).toHaveValue("+51");
  const codes = await country
    .locator("option")
    .evaluateAll((options) =>
      options.map((option) => (option as HTMLOptionElement).value),
    );
  expect(codes).toEqual([
    "+51",
    "+54",
    "+591",
    "+55",
    "+56",
    "+57",
    "+593",
    "+595",
    "+598",
    "+58",
  ]);
});

test("sin nombre, sin apellido o con un celular inválido muestra el mensaje bajo el campo, no llama al backend y conserva lo escrito", async ({
  page,
  request,
}) => {
  const email = uniqueEmail("datosmal");
  await signUpServerless(page, email);

  await fillPersonalData(page, {
    givenName: "",
    familyName: "",
    phone: "12345",
  });
  await continueButton(page).click();

  await expect(page.getByText("Escribe tu nombre.")).toBeVisible();
  await expect(page.getByText("Escribe tu apellido.")).toBeVisible();
  await expect(page.getByText(INVALID_PHONE)).toBeVisible();
  await expect(page.getByLabel("Nombre", { exact: true })).toBeFocused();
  await expect(page.getByLabel("Celular", { exact: true })).toHaveValue(
    "12345",
  );
  expect(await saveRequestsFor(request, email)).toEqual([]);
});

test("la vista previa muestra «Dra. Ana Pérez» con «Dra.», y «Ana Pérez» sin tratamiento", async ({
  page,
}) => {
  await signUpServerless(page, uniqueEmail("vista"));

  await fillPersonalData(page, {
    treatment: "Dra.",
    givenName: "Ana",
    familyName: "Pérez",
    phone: "",
  });
  await expect(page.getByText("Así te verán tus pacientes:")).toContainText(
    "Dra. Ana Pérez",
  );

  await page
    .getByLabel("Tratamiento")
    .selectOption({ label: "Sin tratamiento" });
  await expect(page.getByText("Así te verán tus pacientes:")).toHaveText(
    "Así te verán tus pacientes: Ana Pérez",
  );
});

test("si el backend falla, muestra el error y conserva lo escrito", async ({
  page,
}) => {
  await signUpServerless(page, uniqueEmail("datosfalla"));

  await fillPersonalData(page, {
    givenName: "Falla",
    familyName: "Pérez",
    phone: "987654321",
  });
  await continueButton(page).click();

  await expect(page.getByText(SAVE_ERROR)).toBeVisible();
  await expect(page.getByLabel("Nombre", { exact: true })).toHaveValue("Falla");
  await expect(page.getByRole("heading", { name: "Tus datos" })).toBeVisible();
});

test("«Cerrar sesión» revoca el refresh token, borra las tres cookies y lleva a /login", async ({
  page,
  context,
  request,
}) => {
  const email = uniqueEmail("salir");
  await signUpServerless(page, email);

  await page.getByRole("button", { name: "Cerrar sesión" }).click();

  await page.waitForURL(/\/login$/);
  expect(await sessionCookieNames(context)).toEqual([]);
  expect(await requestsFor(request, email, "/api/auth/sign-out")).toHaveLength(
    1,
  );
});

test("a 375 px no hay desplazamiento horizontal y el botón va a lo ancho", async ({
  page,
}) => {
  await page.setViewportSize({ width: PHONE_WIDTH, height: 800 });
  await signUpServerless(page, uniqueEmail("movil"));

  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
  const form = await page.locator("form").first().boundingBox();
  const button = await continueButton(page).boundingBox();
  expect(button?.width).toBeCloseTo(form?.width ?? 0, 0);
});
