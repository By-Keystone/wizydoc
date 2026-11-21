import type { ULID } from "ulid";

// Copia de los pasos de `users`, porque los módulos no se importan entre sí.
// test/access/contracts.test.ts falla si las dos listas se separan.
export const ONBOARDING_STEPS = [
  "PERSONAL_DATA",
  "PLAN",
  "CLINIC",
  "SCHEDULE",
  "COMPLETED",
] as const;

export type OnboardingStep = (typeof ONBOARDING_STEPS)[number];

// Lo que la policy sabe del usuario de la sesión, leído de su ítem `USER#`.
export interface SessionUser {
  id: ULID;
  email: string;
  confirmed: boolean;
  accountId: ULID;
  onboardingStep: OnboardingStep;
  cognitoSub?: string;
}
