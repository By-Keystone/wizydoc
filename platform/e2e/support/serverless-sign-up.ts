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
