import {
  CLINIC_TIME_ZONE,
  type WallTime,
  wallTimeToInstant,
} from "../../../clinic-time";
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
import type { RescheduleManagedAppointmentUseCase } from "../application/reschedule-managed-appointment.usecase";
import {
  linkUnavailableResponse,
  tokenOf,
} from "./get-managed-appointment.http";
import { RESCHEDULE_FAILED } from "./http-messages";
import { rescheduleConflictResponse } from "./reschedule-slots.http";

export interface RescheduleManagedAppointmentHttpDependencies {
  rescheduleManagedAppointment: Pick<
    RescheduleManagedAppointmentUseCase,
    "execute"
  >;
}

const dayFormat = new Intl.DateTimeFormat("es", {
  weekday: "long",
  day: "numeric",
  month: "long",
  timeZone: CLINIC_TIME_ZONE,
});

/** Como el api de Railway: «… del lunes 21 de diciembre, 09:00. Elige otro.» */
export const slotTakenMessage = (wall: WallTime): string => {
  const day = dayFormat.format(wallTimeToInstant(wall)).replace(",", "");
  return `Otro paciente acaba de tomar el horario del ${day}, ${wall.time}. Elige otro.`;
};

export const handleRescheduleManagedAppointment = async (
  event: ApiGatewayEvent,
  {
    rescheduleManagedAppointment,
  }: RescheduleManagedAppointmentHttpDependencies,
): Promise<ApiGatewayResult> => {
  try {
    const outcome = await rescheduleManagedAppointment.execute(
      tokenOf(event),
      parseJsonBody(event.body),
    );
    switch (outcome.kind) {
      case "rescheduled":
        return noStoreJsonResponse(outcome.view);
      case "unavailable":
        return linkUnavailableResponse();
      case "invalid":
        return messageResponse(HTTP_STATUS.BAD_REQUEST, outcome.message);
      case "conflict":
        return rescheduleConflictResponse(outcome.conflict);
      case "slot-taken":
        return jsonResponse(HTTP_STATUS.CONFLICT, {
          message: slotTakenMessage(outcome.wall),
          code: "SLOT_TAKEN",
        });
    }
  } catch (error) {
    // Sólo el nombre del error: ni el token ni los datos del paciente.
    console.error("[manage-appointment] falló reprogramar:", errorName(error));
    return messageResponse(
      HTTP_STATUS.INTERNAL_SERVER_ERROR,
      RESCHEDULE_FAILED,
    );
  }
};
