// El paso del onboarding no se guarda: se calcula de lo que la persona ya
// guardó (docs/spec/onboarding-by-subdomain/spec.md, «El paso calculado»). Lo
// usan GET /api/me y, después, terminar el onboarding, para que nunca difieran.

export const ONBOARDING_STEPS = [
  "PERSONAL_DATA",
  "PLAN",
  "CLINIC",
  "SCHEDULE",
  "COMPLETED",
] as const;

export type OnboardingStep = (typeof ONBOARDING_STEPS)[number];

export interface OnboardingProgress {
  completed: boolean;
  hasPersonalData: boolean;
  accountHasPlan: boolean;
  isOrganizationAdmin: boolean;
}

export const onboardingStepOf = ({
  completed,
  hasPersonalData,
  accountHasPlan,
  isOrganizationAdmin,
}: OnboardingProgress): OnboardingStep => {
  // Primero: una vez terminado, el onboarding no vuelve aunque después cambien
  // los datos.
  if (completed) return "COMPLETED";
  if (!hasPersonalData) return "PERSONAL_DATA";
  if (!accountHasPlan) return "PLAN";
  if (!isOrganizationAdmin) return "CLINIC";
  return "SCHEDULE";
};
