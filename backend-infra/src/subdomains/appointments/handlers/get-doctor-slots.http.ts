import z from "zod";
import { errorName } from "../../../errors";
import {
  type ApiGatewayResult,
  HTTP_STATUS,
  messageResponse,
  noStoreJsonResponse,
  type PublicApiGatewayEvent,
} from "../../../http/api-gateway";
import type { GetDoctorSlotsUseCase } from "../application/get-doctor-slots.usecase";
import {
  CLINIC_NOT_FOUND,
  DOCTOR_NOT_FOUND,
  DOCTOR_SLOTS_FAILED,
} from "./http-messages";

export interface GetDoctorSlotsHttpDependencies {
  getDoctorSlots: Pick<GetDoctorSlotsUseCase, "execute">;
}

/** Ruta pública (docs/spec/booking-portal-read/spec.md). */
export const handleGetDoctorSlots = async (
  event: PublicApiGatewayEvent,
  { getDoctorSlots }: GetDoctorSlotsHttpDependencies,
): Promise<ApiGatewayResult> => {
  const clinicId = z.ulid().safeParse(event.pathParameters?.clinicId);
  if (!clinicId.success) {
    return messageResponse(HTTP_STATUS.BAD_REQUEST, CLINIC_NOT_FOUND);
  }
  const doctorUserId = z.ulid().safeParse(event.pathParameters?.doctorUserId);
  if (!doctorUserId.success) {
    return messageResponse(HTTP_STATUS.BAD_REQUEST, DOCTOR_NOT_FOUND);
  }

  try {
    const result = await getDoctorSlots.execute({
      clinicId: clinicId.data,
      doctorUserId: doctorUserId.data,
      from: event.queryStringParameters?.from ?? "",
      to: event.queryStringParameters?.to ?? "",
    });
    switch (result.kind) {
      case "invalid-range":
        return messageResponse(HTTP_STATUS.BAD_REQUEST, result.message);
      case "not-found":
        return messageResponse(HTTP_STATUS.NOT_FOUND, CLINIC_NOT_FOUND);
      case "found":
        return noStoreJsonResponse({
          durationMinutes: result.durationMinutes,
          days: result.days,
        });
    }
  } catch (error) {
    console.error("[get-doctor-slots] falló la lectura:", errorName(error));
    return messageResponse(
      HTTP_STATUS.INTERNAL_SERVER_ERROR,
      DOCTOR_SLOTS_FAILED,
    );
  }
};
