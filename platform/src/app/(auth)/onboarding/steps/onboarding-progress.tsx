import { cn } from "@/lib/utils";

// El número de cada paso es fijo (D-2 de docs/features/onboarding-por-pasos/plan.md).
const STEPS = [1, 2, 3, 4];
const TOTAL_STEPS = STEPS.length;
const OPTIONAL_STEP = 4;

interface Props {
  step: number;
}

export function OnboardingProgress({ step }: Props) {
  return (
    <div className="mb-5">
      <p className="text-[13px] font-medium text-brand-gray">
        Paso {step} de {TOTAL_STEPS}
        {step === OPTIONAL_STEP && " · Opcional"}
      </p>
      <div className="mt-1.5 grid grid-cols-4 gap-1" aria-hidden="true">
        {STEPS.map((segment) => (
          <span
            key={segment}
            className={cn(
              "h-1 rounded-full",
              segment <= step ? "bg-brand-teal" : "bg-gray-200",
            )}
          />
        ))}
      </div>
    </div>
  );
}
