import { isServerlessBackend } from "@/lib/backend";
import { type Me, getMe } from "@/lib/auth/me";
import { getOnboardingMode } from "@/lib/auth/onboarding-mode";
import type { OnboardingStep } from "@/lib/auth/onboarding-step";
import { OnboardingForm } from "./onboarding-form";
import { OnboardingStepCard } from "./steps/onboarding-step-card";
import { scheduleApi } from "@/lib/api/schedule";
import { suggestedClinicName } from "@/lib/onboarding/clinic";
import { ApiError } from "@/lib/api/errors";
import { Button } from "@/components/ui/button";
import { onboardingClinicId } from "@/lib/onboarding/finish";
import { LOAD_CLINIC_ERROR } from "@/lib/onboarding/messages";
import Link from "next/link";
import { redirect } from "next/navigation";
import { serverlessSpecialtiesApi } from "@/lib/api/specialties/serverless";
import { ClinicStep } from "./steps/clinic-step";
import { PersonalDataStep } from "./steps/personal-data-step";
import { PlanStep } from "./steps/plan-step";
import { ScheduleStep } from "./steps/schedule-step";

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

// La sede del paso 4 (D-19). Con la sesión vencida, a `/login`; si falla o
// no hay sede, `null` y la página ofrece reintentar.
async function scheduleClinicId(): Promise<string | null> {
  try {
    return await onboardingClinicId();
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) redirect("/login");
    return null;
  }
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

    // «Atrás» desde «Tu consultorio» vuelve a «Tu plan» (D-15).
    const wantsPlan = paso === "plan" && me.onboardingStep === "CLINIC";
    if (me.onboardingStep === "PLAN" || wantsPlan) {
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

    // Con `serverless` toda persona tiene cuenta desde el registro; el
    // `accountId` sólo falta con el api, que nunca llega aquí.
    if (me.onboardingStep === "CLINIC" && me.accountId) {
      // Sin la lista no se puede elegir la especialidad: el paso lo dice en
      // lugar del campo (D-1 de docs/features/especialidades-serverless).
      const specialties = await serverlessSpecialtiesApi
        .list()
        .catch((error: unknown) => {
          if (error instanceof ApiError && error.status === 401) {
            redirect("/login");
          }
          return null;
        });
      return (
        <OnboardingStepCard
          step={3}
          title="Tu consultorio"
          description="Tus pacientes verán estos datos al reservar."
          email={me.email}
        >
          <ClinicStep
            accountId={me.accountId}
            specialties={specialties}
            suggestedName={suggestedClinicName(
              me.treatment,
              me.name,
              me.lastName,
            )}
          />
        </OnboardingStepCard>
      );
    }
  }

  if (me?.onboardingStep === "SCHEDULE") {
    const clinicId = await scheduleClinicId();
    if (!clinicId) {
      // Sin sede no hay dónde guardar el horario. No se redirige a esta misma
      // página, que entraría en bucle: se ofrece reintentar.
      return (
        <OnboardingStepCard
          step={4}
          title="Tu horario de atención"
          description={LOAD_CLINIC_ERROR}
          email={me.email}
        >
          <Button asChild className="w-full">
            <Link href="/onboarding">Intentar de nuevo</Link>
          </Button>
        </OnboardingStepCard>
      );
    }
    // Si ya guardó un horario y volvió, se muestra. Si no se puede leer, el
    // editor empieza vacío: guardar lo reemplaza igual.
    const saved = await scheduleApi.getMine(clinicId).catch(() => null);
    return (
      <OnboardingStepCard
        step={4}
        title="Tu horario de atención"
        description="Tus pacientes solo podrán reservar en estos horarios."
        email={me.email}
      >
        <ScheduleStep saved={saved ?? []} />
      </OnboardingStepCard>
    );
  }

  const mode = await getOnboardingMode();

  return <OnboardingForm isFinishingClinic={mode === "finish-clinic"} />;
}
