"use server";

import type { ActionState } from "@/lib/actions/types";
import { ApiError } from "@/lib/api/errors";
import type { AvailabilityBlock } from "@/lib/api/availability/types";
import { scheduleApi } from "@/lib/api/schedule";
import { isServerlessBackend } from "@/lib/backend";
import {
  finishOnboarding,
  logAndRedirectOnExpiredSession,
  onboardingClinicId,
} from "@/lib/onboarding/finish";
import {
  EMPTY_SCHEDULE_ERROR,
  SAVE_SCHEDULE_ERROR,
} from "@/lib/onboarding/messages";
import {
  MAX_AVAILABILITY_BLOCKS,
  hasScheduleErrors,
  toScheduleByDay,
  validateSchedule,
} from "@/components/clinic/availability/validate-schedule";
import { redirect } from "next/navigation";
import z from "zod";

// 400 (horario inválido), 403 (no atiende en la sede) y 404 traen un mensaje
// en español que se puede mostrar tal cual.
const STATUSES_WITH_MESSAGE = new Set([400, 403, 404]);
// La forma; las horas y los solapes los revisa `validateSchedule`, la misma
// regla que el formulario.
const blocksSchema = z
  .array(
    z.object({
      dayOfWeek: z.number().int().min(0).max(6),
      startTime: z.string(),
      endTime: z.string(),
    }),
  )
  .min(1, { error: EMPTY_SCHEDULE_ERROR })
  .max(MAX_AVAILABILITY_BLOCKS);

/** «Guardar horario»: guarda el horario y termina el onboarding (D-20). */
export async function saveScheduleAction(
  blocks: AvailabilityBlock[],
): Promise<ActionState> {
  if (!isServerlessBackend()) {
    return { status: "error", message: SAVE_SCHEDULE_ERROR };
  }

  const parsed = blocksSchema.safeParse(blocks);
  if (!parsed.success) {
    // Sólo «vacío» tiene un mensaje para la persona; lo demás lo provoca un
    // cliente manipulado, y el mensaje de Zod va en inglés.
    const isEmpty = parsed.error.issues[0].code === "too_small";
    return {
      status: "error",
      message: isEmpty ? EMPTY_SCHEDULE_ERROR : SAVE_SCHEDULE_ERROR,
    };
  }
  const scheduleErrors = validateSchedule(toScheduleByDay(parsed.data));
  if (hasScheduleErrors(scheduleErrors)) {
    return {
      status: "error",
      message: scheduleErrors.total ?? SAVE_SCHEDULE_ERROR,
    };
  }

  let clinicId: string | null;
  try {
    clinicId = await onboardingClinicId();
    if (clinicId) await scheduleApi.saveMine(clinicId, parsed.data);
  } catch (error) {
    if (
      error instanceof ApiError &&
      STATUSES_WITH_MESSAGE.has(error.status) &&
      error.message
    ) {
      return { status: "error", message: error.message };
    }
    logAndRedirectOnExpiredSession(error, "[save-schedule]");
    return { status: "error", message: SAVE_SCHEDULE_ERROR };
  }
  if (!clinicId) redirect("/onboarding");

  return finishOnboarding(clinicId);
}
