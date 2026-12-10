import z from "zod";
import { errorName } from "../../../errors";
import {
  type ApiGatewayResult,
  HTTP_STATUS,
  messageResponse,
  noStoreJsonResponse,
  type PublicApiGatewayEvent,
} from "../../../http/api-gateway";
import type { GetBookingStatusUseCase } from "../application/get-booking-status.usecase";
import { BOOKING_CLINIC_FAILED, CLINIC_NOT_FOUND } from "./http-messages";

export interface GetBookingStatusHttpDependencies {
  getBookingStatus: Pick<GetBookingStatusUseCase, "execute">;
}

/** Ruta pública (docs/spec/booking-closed-link/spec.md). */
export const handleGetBookingStatus = async (
  event: PublicApiGatewayEvent,
  { getBookingStatus }: GetBookingStatusHttpDependencies,
): Promise<ApiGatewayResult> => {
  const clinicId = z.ulid().safeParse(event.pathParameters?.clinicId);
  if (!clinicId.success) {
    return messageResponse(HTTP_STATUS.BAD_REQUEST, CLINIC_NOT_FOUND);
  }

  try {
    const result = await getBookingStatus.execute(clinicId.data);
    if (result.kind === "not-found") {
      return messageResponse(HTTP_STATUS.NOT_FOUND, CLINIC_NOT_FOUND);
    }
    return noStoreJsonResponse({
      isAcceptingBookings: result.isAcceptingBookings,
      patientContact: result.patientContact,
    });
  } catch (error) {
    console.error("[get-booking-status] falló la lectura:", errorName(error));
    return messageResponse(
      HTTP_STATUS.INTERNAL_SERVER_ERROR,
      BOOKING_CLINIC_FAILED,
    );
  }
};
