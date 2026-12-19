import type { APIRequestContext, Page } from "@playwright/test";
import { FAKE_BACKEND_URL } from "../support/env";
import { reachClinicStepServerless } from "../support/serverless-sign-up";
import { expect, test } from "../support/test";
import { uniqueEmail } from "../support/users";

const CLINIC_ERROR = "No pudimos crear tu consultorio. Intenta de nuevo.";

interface RecordedRequest {
  path: string;
  body?: Record<string, unknown>;
}

async function clinicRequestsFor(
  request: APIRequestContext,
  email: string,
): Promise<RecordedRequest[]> {
  const response = await request.get(
    `${FAKE_BACKEND_URL}/__requests?email=${encodeURIComponent(email)}`,
  );
  const recorded: RecordedRequest[] = await response.json();
  return recorded.filter((entry) => entry.path === "/api/organizations");
}

const nameField = (page: Page) =>
  page.getByLabel("Nombre del consultorio", { exact: true });
const addressField = (page: Page) =>
  page.getByLabel("Dirección", { exact: true });
const specialtyField = (page: Page) =>
  page.getByLabel("Tu especialidad", { exact: true });
const createButton = (page: Page) =>
  page.getByRole("button", { name: "Crear mi consultorio" });

test("después de «Tu plan» se ve «Tu consultorio» con «Paso 3 de 4» y el nombre sugerido con «Dra.»", async ({
  page,
}) => {
  await reachClinicStepServerless(page, uniqueEmail("consul"), {
    treatment: "Dra.",
  });

  await expect(
    page.getByRole("heading", { name: "Tu consultorio" }),
  ).toBeVisible();
  await expect(nameField(page)).toHaveValue("Consultorio de la Dra. Ana Pérez");
});

test("sin tratamiento, el nombre sugerido es «Consultorio de Ana Pérez»", async ({
  page,
}) => {
  await reachClinicStepServerless(page, uniqueEmail("consulsin"));

  await expect(nameField(page)).toHaveValue("Consultorio de Ana Pérez");
});

test("con los tres campos, «Crear mi consultorio» crea la organización y lleva al paso siguiente", async ({
  page,
  request,
}) => {
  const email = uniqueEmail("consulok");
  await reachClinicStepServerless(page, email);

  await addressField(page).fill("Av. José Larco 812, Miraflores");
  await specialtyField(page).selectOption("Dermatología");
  await createButton(page).click();

  await expect(
    page.getByRole("heading", { name: "Tu horario de atención" }),
  ).toBeVisible();
  const requests = await clinicRequestsFor(request, email);
  expect(requests).toHaveLength(1);
  expect(requests[0].body).toEqual({
    name: "Consultorio de Ana Pérez",
    address: "Av. José Larco 812, Miraflores",
    specialty: "Dermatología",
  });
});

test("sin dirección o sin especialidad muestra el mensaje bajo el campo, no llama al backend y conserva lo escrito", async ({
  page,
  request,
}) => {
  const email = uniqueEmail("consulmal");
  await reachClinicStepServerless(page, email);

  await nameField(page).fill("Mi consultorio");
  await createButton(page).click();

  await expect(
    page.getByText("Escribe la dirección de tu consultorio."),
  ).toBeVisible();
  await expect(page.getByText("Elige tu especialidad.")).toBeVisible();
  await expect(addressField(page)).toBeFocused();
  await expect(nameField(page)).toHaveValue("Mi consultorio");
  expect(await clinicRequestsFor(request, email)).toEqual([]);
});

test("si el backend falla, muestra el error y conserva lo escrito", async ({
  page,
}) => {
  await reachClinicStepServerless(page, uniqueEmail("consulfalla"));

  await addressField(page).fill("FallaConsultorio");
  await specialtyField(page).selectOption("Pediatría");
  await createButton(page).click();

  await expect(page.getByText(CLINIC_ERROR)).toBeVisible();
  await expect(addressField(page)).toHaveValue("FallaConsultorio");
  await expect(page.getByText("Paso 3 de 4")).toBeVisible();
});

test("«Atrás» lleva a «Tu plan» y, al continuar, vuelve a «Tu consultorio» con lo escrito", async ({
  page,
}) => {
  await reachClinicStepServerless(page, uniqueEmail("consulatras"));
  await nameField(page).fill("Clínica Larco");
  await addressField(page).fill("Av. José Larco 812");
  await specialtyField(page).selectOption("Pediatría");

  await page.getByRole("link", { name: "Atrás" }).click();
  await expect(page.getByRole("heading", { name: "Tu plan" })).toBeVisible();
  await page.getByRole("button", { name: "Continuar", exact: true }).click();

  await expect(page.getByText("Paso 3 de 4")).toBeVisible();
  await expect(nameField(page)).toHaveValue("Clínica Larco");
  await expect(addressField(page)).toHaveValue("Av. José Larco 812");
  await expect(specialtyField(page)).toHaveValue("Pediatría");
});

test("si cambia su nombre en «Tus datos» sin haber editado la sugerencia, la sugerencia usa el nombre nuevo", async ({
  page,
}) => {
  await reachClinicStepServerless(page, uniqueEmail("consulnombre"));
  await addressField(page).fill("Av. José Larco 812");

  await page.goto("/onboarding?paso=datos");
  await page.getByLabel("Nombre", { exact: true }).fill("Lucía");
  await page.getByRole("button", { name: "Continuar", exact: true }).click();
  await page.getByText("Paso 3 de 4").waitFor();

  await expect(nameField(page)).toHaveValue("Consultorio de Lucía Pérez");
  await expect(addressField(page)).toHaveValue("Av. José Larco 812");
});

test("«Tu consultorio» muestra las especialidades de la lista, sin elegir ninguna", async ({
  page,
}) => {
  await reachClinicStepServerless(page, uniqueEmail("consullista"));

  await expect(specialtyField(page).locator("option")).toHaveText([
    "Elige tu especialidad",
    "Cardiología",
    "Dermatología",
    "Ginecología y obstetricia",
    "Medicina general",
    "Pediatría",
  ]);
  await expect(specialtyField(page)).toHaveValue("");
});

test("si la lista de especialidades no carga, lo dice y no deja crear el consultorio", async ({
  page,
}) => {
  await reachClinicStepServerless(page, uniqueEmail("consulsinlista"));

  await expect(
    page.getByText("No pudimos cargar las especialidades. Intenta de nuevo."),
  ).toBeVisible();
  await expect(createButton(page)).toBeDisabled();
  await expect(
    page.getByRole("link", { name: "Intentar de nuevo" }),
  ).toHaveAttribute("href", "/onboarding");
});
