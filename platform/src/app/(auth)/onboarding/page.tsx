import { isServerlessBackend } from "@/lib/backend";
import { type Me, getMe } from "@/lib/auth/me";
import { getOnboardingMode } from "@/lib/auth/onboarding-mode";
import type { OnboardingStep } from "@/lib/auth/onboarding-step";
import { OnboardingForm } from "./onboarding-form";
import { OnboardingStepCard } from "./steps/onboarding-step-card";
import { PersonalDataStep } from "./steps/personal-data-step";
import { PlanStep } from "./steps/plan-step";

// Con «Atrás», «Tus datos» se puede volver a ver hasta crear el consultorio;
// después, los datos se cambian en «Mi perfil» (D-10 del plan).
const STEPS_BEFORE_CLINIC: readonly (OnboardingStep | null)[] = [
  "PLAN",
  "CLINIC",
];

function wantsPersonalData(me: Me, step: string | undefined) {
  if (me.onboardingStep === "PERSONAL_DATA") return true;
  return step === "datos" && STEPS_BEFORE_CLINIC.includes(me.onboardingStep);
}

export default async function OnboardingPage({
  searchParams,
}: {
  searchParams: Promise<{ paso?: string }>;
}) {
  // Con `serverless`, el backend calcula el paso y aquí sólo se elige su
  // pantalla (D-1 de docs/features/onboarding-por-pasos/plan.md). Los pasos
  // que todavía no tienen pantalla siguen con el formulario de primer-uso.
  const me = isServerlessBackend() ? await getMe() : null;
  if (me) {
    const { paso } = await searchParams;

    if (wantsPersonalData(me, paso)) {
      return (
        <OnboardingStepCard
          step={1}
          title="Tus datos"
          description="Tus pacientes verán tu nombre al reservar."
          email={me.email}
        >
          <PersonalDataStep
            saved={{
              treatment: me.treatment ?? "",
              givenName: me.name,
              familyName: me.lastName,
              phone: me.phone ?? "",
            }}
          />
        </OnboardingStepCard>
      );
    }

    if (me.onboardingStep === "PLAN") {
      return (
        <OnboardingStepCard
          step={2}
          title="Tu plan"
          description="Ningún plan limita médicos. Cambian las citas al mes y las sedes."
          email={me.email}
        >
          <PlanStep />
        </OnboardingStepCard>
      );
    }
  }

  const mode = await getOnboardingMode();

  return <OnboardingForm isFinishingClinic={mode === "finish-clinic"} />;
}
