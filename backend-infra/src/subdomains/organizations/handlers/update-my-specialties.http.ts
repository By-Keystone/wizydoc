import type { AuthorizeRequestUseCase } from "../../../authorization/application/authorize-request.usecase";
import { handlePrivateRoute } from "../../../authorization/handlers/private-route";
import {
  type ApiGatewayResult,
  HTTP_STATUS,
  jsonResponse,
  messageResponse,
  type PrivateApiGatewayEvent,
  parseJsonBody,
} from "../../../http/api-gateway";
import {
  INVALID_SPECIALTIES,
  type UpdateMySpecialtiesUseCase,
  updateMySpecialtiesInputSchema,
} from "../application/update-my-specialties.usecase";
import { NOT_DOCTOR_IN_CLINIC, SPECIALTIES_SAVE_FAILED } from "./http-messages";
import { clinicIdOf } from "../../../http/route-clinic";

export interface UpdateMySpecialtiesHttpDependencies {
  authorizeRequest: Pick<AuthorizeRequestUseCase, "execute">;
  updateMySpecialties: Pick<UpdateMySpecialtiesUseCase, "execute">;
}

export const handleUpdateMySpecialties = async (
  event: PrivateApiGatewayEvent,
  {
    authorizeRequest,
    updateMySpecialties,
  }: UpdateMySpecialtiesHttpDependencies,
): Promise<ApiGatewayResult> => {
  const parsed = updateMySpecialtiesInputSchema.safeParse(
    parseJsonBody(event.body),
  );
  if (!parsed.success) {
    return messageResponse(HTTP_STATUS.BAD_REQUEST, INVALID_SPECIALTIES);
  }

  return handlePrivateRoute(
    event,
    authorizeRequest,
    async (request) => {
      const result = await updateMySpecialties.execute(
        request,
        clinicIdOf(event),
        parsed.data,
      );
      if (result.kind === "forbidden") {
        return messageResponse(HTTP_STATUS.FORBIDDEN, NOT_DOCTOR_IN_CLINIC);
      }
      return jsonResponse(HTTP_STATUS.OK, {
        specialties: result.specialties,
        canEdit: true,
      });
    },
    SPECIALTIES_SAVE_FAILED,
  );
};
