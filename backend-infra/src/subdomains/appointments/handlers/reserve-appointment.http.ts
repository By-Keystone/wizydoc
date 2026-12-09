import { errorName } from "../../../errors";
import {
  type ApiGatewayEvent,
  type ApiGatewayResult,
  HTTP_STATUS,
  jsonResponse,
  messageResponse,
  parseJsonBody,
} from "../../../http/api-gateway";
import { INVALID_REQUEST } from "../../../http/messages";
import { toWallTime } from "../../../clinic-time";
import {
  BOOKING_OPTION_UNAVAILABLE,
  type ReserveAppointmentUseCase,
  reserveAppointmentSchema,
  SLOT_UNAVAILABLE,
} from "../application/reserve-appointment.usecase";
import {
  APPOINTMENT_CREATED,
  BOOKING_CLOSED,
  BOOKING_CLOSED_CODE,
  RESERVE_APPOINTMENT_FAILED,
} from "./http-messages";

export interface ReserveAppointmentHttpDependencies {
  reserveAppointment: Pick<ReserveAppointmentUseCase, "execute">;
  now?: () => Date;
}

/** Ruta pública (docs/spec/booking-reserve/spec.md). */
export const handleReserveAppointment = async (
  event: ApiGatewayEvent,
  {
    reserveAppointment,
    now = () => new Date(),
  }: ReserveAppointmentHttpDependencies,
): Promise<ApiGatewayResult> => {
  const parsed = reserveAppointmentSchema(toWallTime(now()).date).safeParse(
    parseJsonBody(event.body),
  );
  if (!parsed.success) {
    return messageResponse(
      HTTP_STATUS.BAD_REQUEST,
      parsed.error.issues[0]?.message ?? INVALID_REQUEST,
    );
  }

  try {
    const result = await reserveAppointment.execute(parsed.data);
    switch (result.kind) {
      case "booked":
        return jsonResponse(HTTP_STATUS.CREATED, {
          message: APPOINTMENT_CREATED,
        });
      case "option-unavailable":
        return messageResponse(
          HTTP_STATUS.NOT_FOUND,
          BOOKING_OPTION_UNAVAILABLE,
        );
      case "slot-unavailable":
        return messageResponse(HTTP_STATUS.CONFLICT, SLOT_UNAVAILABLE);
      case "booking-closed":
        return jsonResponse(HTTP_STATUS.CONFLICT, {
          message: BOOKING_CLOSED,
          code: BOOKING_CLOSED_CODE,
        });
    }
  } catch (error) {
    console.error("[reserve-appointment] falló la reserva:", errorName(error));
    return messageResponse(
      HTTP_STATUS.INTERNAL_SERVER_ERROR,
      RESERVE_APPOINTMENT_FAILED,
    );
  }
};
