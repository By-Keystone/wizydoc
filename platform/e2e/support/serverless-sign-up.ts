import type { Page } from "@playwright/test";

const CORRECT_CODE = "482913";
export const SERVERLESS_PASSWORD = "Consulta-Miraflores-2026";

/** Registro completo contra el falso backend; termina en `/onboarding`. */
export async function signUpServerless(page: Page, email: string) {
  await page.goto("/register");
  await page.getByLabel("Correo electrónico", { exact: true }).fill(email);
  await page.getByRole("button", { name: "Continuar", exact: true }).click();
  await page
    .getByLabel("Código de 6 dígitos", { exact: true })
    .pressSequentially(CORRECT_CODE);
  await page
    .getByLabel("Contraseña", { exact: true })
    .fill(SERVERLESS_PASSWORD);
  await page.getByRole("button", { name: "Crear cuenta", exact: true }).click();
  await page.waitForURL(/\/onboarding$/);
}

interface PersonalDataOptions {
  givenName?: string;
  treatment?: string;
  countryCode?: string;
  phone?: string;
}

/** Registro y «Tus datos» contra el falso backend; termina en «Tu plan». */
export async function reachPlanStepServerless(
  page: Page,
  email: string,
  {
    givenName = "Ana",
    treatment,
    countryCode = "+51",
    phone = "987 654 321",
  }: PersonalDataOptions = {},
) {
  await signUpServerless(page, email);
  if (treatment) {
    await page.getByLabel("Tratamiento").selectOption({ label: treatment });
  }
  await page.getByLabel("Nombre", { exact: true }).fill(givenName);
  await page.getByLabel("Apellido", { exact: true }).fill("Pérez");
  await page.getByLabel("Código de país").selectOption(countryCode);
  await page.getByLabel("Celular", { exact: true }).fill(phone);
  await page.getByRole("button", { name: "Continuar", exact: true }).click();
  await page.getByRole("heading", { name: "Tu plan" }).waitFor();
}

/** Hasta «Tu plan» y lo guarda; termina en «Tu consultorio». */
export async function reachClinicStepServerless(
  page: Page,
  email: string,
  options: PersonalDataOptions = {},
) {
  await reachPlanStepServerless(page, email, options);
  await page.getByRole("button", { name: "Continuar", exact: true }).click();
  await page.getByText("Paso 3 de 4").waitFor();
}

/** Hasta «Tu consultorio» y lo crea; termina en «Tu horario de atención». */
export async function reachScheduleStepServerless(
  page: Page,
  email: string,
  { address = "Av. José Larco 812, Miraflores" }: { address?: string } = {},
) {
  await reachClinicStepServerless(page, email);
  await page.getByLabel("Dirección", { exact: true }).fill(address);
  await page
    .getByLabel("Tu especialidad", { exact: true })
    .selectOption("Pediatría");
  await page.getByRole("button", { name: "Crear mi consultorio" }).click();
  await page.getByText("Paso 4 de 4").waitFor();
}
