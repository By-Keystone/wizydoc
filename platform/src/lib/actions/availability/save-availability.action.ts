"use server";

import { scheduleBlocksSchema } from "@/components/clinic/availability/blocks-schema";
import {
  hasScheduleErrors,
  toScheduleByDay,
  validateSchedule,
} from "@/components/clinic/availability/validate-schedule";
import { ApiError } from "@/lib/api/errors";
import { doFetchJson } from "@/lib/api/fetch";
import { scheduleApi } from "@/lib/api/schedule";
import { STATUSES_WITH_MESSAGE } from "@/lib/api/schedule/statuses";
import { decodeSegment } from "@/lib/auth/load-workspace";
import { isServerlessBackend } from "@/lib/backend";
import { SAVE_SCHEDULE_ERROR } from "@/lib/onboarding/messages";
import { toActionState } from "@/lib/actions/to-action-state";
import { tags } from "@/lib/api/availability";
import type { AvailabilityBlock } from "@/lib/api/availability/types";
import { getSession } from "@/lib/auth/session";
import { revalidateTag } from "next/cache";

const VALIDATION_PATH_PREFIX = /(^|, )(body|params|querystring|headers)\/\S* /g;

// backend-infra exige al menos un bloque: un horario no se vacía
// (docs/features/horario-serverless/plan.md, D-3). Distinto del onboarding,
// que ofrece «Lo hago después».
const EMPTY_SCHEDULE_ERROR = "Agrega al menos un horario.";
const UNAUTHORIZED = 401;

export type SaveAvailabilityState =
  | { status: "idle" }
  | { status: "success" }
  | { status: "error"; message: string }
  | { status: "auth-expired" };

/**
 * Reemplaza toda la disponibilidad del doctor autenticado en una clínica
 * (replace-all). El backend resuelve el doctor por la sesión + el clinicId.
 */
export async function saveAvailability(
  clinicId: string,
  blocks: AvailabilityBlock[],
): Promise<SaveAvailabilityState> {
  if (isServerlessBackend()) return saveServerlessSchedule(clinicId, blocks);

  const session = await getSession();
  if (!session) return { status: "auth-expired" };

  try {
    await doFetchJson(`/clinic/${clinicId}/availability`, {
      method: "PUT",
      body: JSON.stringify({ availabilities: blocks }),
    });

    revalidateTag(tags.clinicAvailability(clinicId));
    return { status: "success" };
  } catch (error) {
    const state = toActionState(error);
    if (state.status !== "error") return state;
    return {
      status: "error",
      message: state.message.replace(VALIDATION_PATH_PREFIX, "$1"),
    };
  }
}

/** Con `serverless`, el horario va a backend-infra (D-2 y D-3). */
async function saveServerlessSchedule(
  clinicId: string,
  blocks: AvailabilityBlock[],
): Promise<SaveAvailabilityState> {
  const parsed = scheduleBlocksSchema.min(1).safeParse(blocks);
  if (!parsed.success) {
    // Sólo «vacío» tiene un mensaje para la persona; lo demás lo provoca un
    // cliente manipulado, y el mensaje de Zod va en inglés.
    const isEmpty = parsed.error.issues[0]?.code === "too_small";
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

  try {
    await scheduleApi.saveMine(
      decodeSegment(clinicId) ?? clinicId,
      parsed.data,
    );
    return { status: "success" };
  } catch (error) {
    if (error instanceof ApiError && error.status === UNAUTHORIZED) {
      return { status: "auth-expired" };
    }
    if (
      error instanceof ApiError &&
      STATUSES_WITH_MESSAGE.has(error.status) &&
      error.message
    ) {
      return { status: "error", message: error.message };
    }
    console.error("[save-availability]", {
      httpStatus: error instanceof ApiError ? error.status : undefined,
      errorName: error instanceof Error ? error.name : typeof error,
    });
    return { status: "error", message: SAVE_SCHEDULE_ERROR };
  }
}
