import { isServerlessBackend } from "@/lib/backend";
import { getMe } from "@/lib/auth/me";
import { getOnboardingMode } from "@/lib/auth/onboarding-mode";
import { OnboardingForm } from "./onboarding-form";
import { OnboardingStepCard } from "./steps/onboarding-step-card";
import { PersonalDataStep } from "./steps/personal-data-step";

export default async function OnboardingPage() {
  // Con `serverless`, el backend calcula el paso y aquí sólo se elige su
  // pantalla (D-1 de docs/features/onboarding-por-pasos/plan.md). Los pasos
  // que todavía no tienen pantalla siguen con el formulario de primer-uso.
  if (isServerlessBackend()) {
    const me = await getMe();
    if (me?.onboardingStep === "PERSONAL_DATA") {
      return (
        <OnboardingStepCard
          step={1}
          title="Tus datos"
          description="Tus pacientes verán tu nombre al reservar."
          email={me.email}
        >
          <PersonalDataStep />
        </OnboardingStepCard>
      );
    }
  }

  const mode = await getOnboardingMode();

  return <OnboardingForm isFinishingClinic={mode === "finish-clinic"} />;
}
