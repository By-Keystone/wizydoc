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
import type { CancelManagedAppointmentUseCase } from "../application/cancel-managed-appointment.usecase";
import {
  linkUnavailableResponse,
  tokenOf,
} from "./get-managed-appointment.http";
import {
  APPOINTMENT_CHANGED,
  CANCEL_FAILED,
  LESS_THAN_NOTICE,
} from "./http-messages";

export interface CancelManagedAppointmentHttpDependencies {
  cancelManagedAppointment: Pick<CancelManagedAppointmentUseCase, "execute">;
}

export const handleCancelManagedAppointment = async (
  event: ApiGatewayEvent,
  { cancelManagedAppointment }: CancelManagedAppointmentHttpDependencies,
): Promise<ApiGatewayResult> => {
  try {
    const outcome = await cancelManagedAppointment.execute(
      tokenOf(event),
      parseJsonBody(event.body),
    );
    switch (outcome.kind) {
      case "cancelled":
        return noStoreJsonResponse(outcome.view);
      case "unavailable":
        return linkUnavailableResponse();
      case "invalid":
        return messageResponse(HTTP_STATUS.BAD_REQUEST, outcome.message);
      case "not-allowed":
        return jsonResponse(HTTP_STATUS.CONFLICT, {
          message: LESS_THAN_NOTICE,
          code: "CANCEL_NOT_ALLOWED",
        });
      case "changed":
        return jsonResponse(HTTP_STATUS.CONFLICT, {
          message: APPOINTMENT_CHANGED,
          code: "APPOINTMENT_CHANGED",
        });
    }
  } catch (error) {
    // Sólo el nombre del error: ni el token ni los datos del paciente.
    console.error("[manage-appointment] falló cancelar:", errorName(error));
    return messageResponse(HTTP_STATUS.INTERNAL_SERVER_ERROR, CANCEL_FAILED);
  }
};
