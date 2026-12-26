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
import type { GetManagedAppointmentUseCase } from "../application/get-managed-appointment.usecase";
import {
  MANAGE_LINK_UNAVAILABLE,
  MANAGE_LINK_UNAVAILABLE_CODE,
  MANAGE_VIEW_FAILED,
} from "./http-messages";

export interface GetManagedAppointmentHttpDependencies {
  getManagedAppointment: Pick<GetManagedAppointmentUseCase, "execute">;
}

/** El 404 de todo link que no sirve, también en cancelar y reprogramar. */
export const linkUnavailableResponse = (): ApiGatewayResult =>
  jsonResponse(HTTP_STATUS.NOT_FOUND, {
    message: MANAGE_LINK_UNAVAILABLE,
    code: MANAGE_LINK_UNAVAILABLE_CODE,
  });

/** El token del cuerpo: en la ruta quedaría en los logs de acceso. */
export const tokenOf = (event: ApiGatewayEvent): unknown => {
  const body = parseJsonBody(event.body);
  return body && typeof body === "object" && "token" in body
    ? body.token
    : undefined;
};

export const handleGetManagedAppointment = async (
  event: ApiGatewayEvent,
  { getManagedAppointment }: GetManagedAppointmentHttpDependencies,
): Promise<ApiGatewayResult> => {
  try {
    const view = await getManagedAppointment.execute(tokenOf(event));
    return view ? noStoreJsonResponse(view) : linkUnavailableResponse();
  } catch (error) {
    // Sólo el nombre del error: ni el token ni los datos del paciente.
    console.error("[manage-appointment] falló ver la cita:", errorName(error));
    return messageResponse(
      HTTP_STATUS.INTERNAL_SERVER_ERROR,
      MANAGE_VIEW_FAILED,
    );
  }
};
