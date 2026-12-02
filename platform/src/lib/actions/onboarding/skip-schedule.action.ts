"use server";

import type { ActionState } from "@/lib/actions/types";
import { isServerlessBackend } from "@/lib/backend";
import {
  finishOnboarding,
  logAndRedirectOnExpiredSession,
  onboardingClinicId,
} from "@/lib/onboarding/finish";
import { FINISH_ONBOARDING_ERROR } from "@/lib/onboarding/messages";
import { redirect } from "next/navigation";

/** «Lo hago después»: termina el onboarding sin horario (D-20). */
export async function skipScheduleAction(): Promise<ActionState> {
  if (!isServerlessBackend()) {
    return { status: "error", message: FINISH_ONBOARDING_ERROR };
  }

  let clinicId: string | null;
  try {
    clinicId = await onboardingClinicId();
  } catch (error) {
    logAndRedirectOnExpiredSession(error, "[skip-schedule]");
    return { status: "error", message: FINISH_ONBOARDING_ERROR };
  }
  if (!clinicId) redirect("/onboarding");

  return finishOnboarding(clinicId);
}
