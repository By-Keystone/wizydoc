import z from "zod";
import { errorName } from "../../../errors";
import {
  type ApiGatewayResult,
  HTTP_STATUS,
  messageResponse,
  noContentResponse,
  parseJsonBody,
  type PublicApiGatewayEvent,
} from "../../../http/api-gateway";
import { INVALID_REQUEST } from "../../../http/messages";
import { visitorIdSchema } from "../domain/visitor-id";
import type { RecordMissedBookingUseCase } from "../application/record-missed-booking.usecase";
import { CLINIC_NOT_FOUND, MISSED_BOOKING_FAILED } from "./http-messages";

export interface RecordMissedBookingHttpDependencies {
  recordMissedBooking: Pick<RecordMissedBookingUseCase, "execute">;
}

/** Ruta pública (docs/spec/booking-closed-link/spec.md). */
export const handleRecordMissedBooking = async (
  event: PublicApiGatewayEvent,
  { recordMissedBooking }: RecordMissedBookingHttpDependencies,
): Promise<ApiGatewayResult> => {
  const clinicId = z.ulid().safeParse(event.pathParameters?.clinicId);
  if (!clinicId.success) {
    return messageResponse(HTTP_STATUS.BAD_REQUEST, CLINIC_NOT_FOUND);
  }

  const body = z
    .object({ visitorId: visitorIdSchema })
    .safeParse(parseJsonBody(event.body));
  if (!body.success) {
    return messageResponse(HTTP_STATUS.BAD_REQUEST, INVALID_REQUEST);
  }

  try {
    const result = await recordMissedBooking.execute(
      clinicId.data,
      body.data.visitorId,
    );
    return result.kind === "not-found"
      ? messageResponse(HTTP_STATUS.NOT_FOUND, CLINIC_NOT_FOUND)
      : noContentResponse();
  } catch (error) {
    console.error(
      "[record-missed-booking] falló el registro:",
      errorName(error),
    );
    return messageResponse(
      HTTP_STATUS.INTERNAL_SERVER_ERROR,
      MISSED_BOOKING_FAILED,
    );
  }
};
