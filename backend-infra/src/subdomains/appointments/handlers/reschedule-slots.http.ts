import { errorName } from "../../../errors";
import {
  type ApiGatewayEvent,
  type ApiGatewayResult,
  HTTP_STATUS,
  jsonResponse,
  messageResponse,
  noStoreJsonResponse,
  parseJsonBody,
} from "../../../http/api-gateway";
import type {
  GetRescheduleSlotsUseCase,
  RescheduleConflict,
} from "../application/get-reschedule-slots.usecase";
import {
  linkUnavailableResponse,
  tokenOf,
} from "./get-managed-appointment.http";
import {
  ALREADY_RESCHEDULED,
  APPOINTMENT_CHANGED,
  LESS_THAN_NOTICE,
  RESCHEDULE_SLOTS_FAILED,
} from "./http-messages";

export interface RescheduleSlotsHttpDependencies {
  rescheduleSlots: Pick<GetRescheduleSlotsUseCase, "slots" | "hasSlots">;
}

/** El 409 de una cita que no se puede reprogramar; lo usa también reprogramar. */
export const rescheduleConflictResponse = (
  conflict: RescheduleConflict,
): ApiGatewayResult => {
  switch (conflict) {
    case "CHANGED":
      return jsonResponse(HTTP_STATUS.CONFLICT, {
        message: APPOINTMENT_CHANGED,
        code: "APPOINTMENT_CHANGED",
      });
    case "DEADLINE":
      return jsonResponse(HTTP_STATUS.CONFLICT, {
        message: LESS_THAN_NOTICE,
        code: "RESCHEDULE_NOT_ALLOWED",
      });
    case "LIMIT":
      return jsonResponse(HTTP_STATUS.CONFLICT, {
        message: ALREADY_RESCHEDULED,
        code: "RESCHEDULE_NOT_ALLOWED",
      });
  }
};

const failed = (route: string, error: unknown): ApiGatewayResult => {
  // Sólo el nombre del error: ni el token ni los datos del paciente.
  console.error(`[manage-appointment] falló ${route}:`, errorName(error));
  return messageResponse(
    HTTP_STATUS.INTERNAL_SERVER_ERROR,
    RESCHEDULE_SLOTS_FAILED,
  );
};

export const handleRescheduleSlots = async (
  event: ApiGatewayEvent,
  { rescheduleSlots }: RescheduleSlotsHttpDependencies,
): Promise<ApiGatewayResult> => {
  try {
    const outcome = await rescheduleSlots.slots(
      tokenOf(event),
      parseJsonBody(event.body),
    );
    switch (outcome.kind) {
      case "found":
        return noStoreJsonResponse({
          durationMinutes: outcome.durationMinutes,
          days: outcome.days,
        });
      case "unavailable":
        return linkUnavailableResponse();
      case "invalid":
        return messageResponse(HTTP_STATUS.BAD_REQUEST, outcome.message);
      case "conflict":
        return rescheduleConflictResponse(outcome.conflict);
    }
  } catch (error) {
    return failed("los horarios", error);
  }
};

export const handleHasRescheduleSlots = async (
  event: ApiGatewayEvent,
  { rescheduleSlots }: RescheduleSlotsHttpDependencies,
): Promise<ApiGatewayResult> => {
  try {
    const outcome = await rescheduleSlots.hasSlots(tokenOf(event));
    switch (outcome.kind) {
      case "found":
        return noStoreJsonResponse({ hasSlots: outcome.hasSlots });
      case "unavailable":
        return linkUnavailableResponse();
      case "conflict":
        return rescheduleConflictResponse(outcome.conflict);
    }
  } catch (error) {
    return failed("si quedan horarios", error);
  }
};
