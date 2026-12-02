import { AuthCard } from "@/components/common/auth-card";
import { signOutAction } from "@/lib/actions/session/sign-out.action";
import type { ReactNode } from "react";
import { OnboardingProgress } from "./onboarding-progress";

interface Props {
  step: number;
  title: string;
  description: string;
  /** El correo de la sesión: el onboarding no lo pide, así que se muestra aquí. */
  email: string;
  children: ReactNode;
}

/** La tarjeta común de cada paso: el avance, el contenido y «Cerrar sesión». */
export function OnboardingStepCard({
  step,
  title,
  description,
  email,
  children,
}: Props) {
  return (
    <AuthCard
      header={<OnboardingProgress step={step} />}
      title={title}
      description={description}
    >
      {children}
      {/* Un form con su action: sirve aunque se pulse antes de hidratar. */}
      <form
        action={signOutAction}
        className="mt-6 border-t border-gray-100 pt-4 text-center text-sm text-brand-gray"
      >
        <p className="break-words">Entraste como {email}</p>
        <button
          type="submit"
          className="inline-flex min-h-10 items-center font-medium text-brand-teal hover:text-brand-teal-dark"
        >
          Cerrar sesión
        </button>
      </form>
    </AuthCard>
  );
}
