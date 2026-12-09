import z from "zod";
import { errorName } from "../../../errors";
import {
  type ApiGatewayResult,
  HTTP_STATUS,
  messageResponse,
  noStoreJsonResponse,
  type PublicApiGatewayEvent,
} from "../../../http/api-gateway";
import type { GetBookingClinicUseCase } from "../application/get-booking-clinic.usecase";
import { BOOKING_CLINIC_FAILED, CLINIC_NOT_FOUND } from "./http-messages";

export interface GetBookingClinicHttpDependencies {
  getBookingClinic: Pick<GetBookingClinicUseCase, "execute">;
}

/** Ruta pública (docs/spec/booking-portal-read/spec.md). */
export const handleGetBookingClinic = async (
  event: PublicApiGatewayEvent,
  { getBookingClinic }: GetBookingClinicHttpDependencies,
): Promise<ApiGatewayResult> => {
  const clinicId = z.ulid().safeParse(event.pathParameters?.clinicId);
  if (!clinicId.success) {
    return messageResponse(HTTP_STATUS.BAD_REQUEST, CLINIC_NOT_FOUND);
  }

  try {
    const result = await getBookingClinic.execute(clinicId.data);
    if (result.kind === "not-found") {
      return messageResponse(HTTP_STATUS.NOT_FOUND, CLINIC_NOT_FOUND);
    }
    return noStoreJsonResponse({
      clinic: result.clinic,
      doctors: result.doctors,
    });
  } catch (error) {
    console.error("[get-booking-clinic] falló la lectura:", errorName(error));
    return messageResponse(
      HTTP_STATUS.INTERNAL_SERVER_ERROR,
      BOOKING_CLINIC_FAILED,
    );
  }
};
