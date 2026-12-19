import type { AuthorizeRequestUseCase } from "../../../authorization/application/authorize-request.usecase";
import { handlePrivateRoute } from "../../../authorization/handlers/private-route";
import {
  type ApiGatewayResult,
  HTTP_STATUS,
  messageResponse,
  noStoreJsonResponse,
  type PrivateApiGatewayEvent,
} from "../../../http/api-gateway";
import type { GetMySpecialtiesUseCase } from "../application/get-my-specialties.usecase";
import { NOT_DOCTOR_IN_CLINIC, SPECIALTIES_READ_FAILED } from "./http-messages";
import { clinicIdOf } from "../../../http/route-clinic";

export interface GetMySpecialtiesHttpDependencies {
  authorizeRequest: Pick<AuthorizeRequestUseCase, "execute">;
  getMySpecialties: Pick<GetMySpecialtiesUseCase, "execute">;
}

export const handleGetMySpecialties = (
  event: PrivateApiGatewayEvent,
  { authorizeRequest, getMySpecialties }: GetMySpecialtiesHttpDependencies,
): Promise<ApiGatewayResult> =>
  handlePrivateRoute(
    event,
    authorizeRequest,
    async (request) => {
      const result = await getMySpecialties.execute(request, clinicIdOf(event));
      if (result.kind === "not-doctor") {
        return messageResponse(HTTP_STATUS.FORBIDDEN, NOT_DOCTOR_IN_CLINIC);
      }
      return noStoreJsonResponse({
        specialties: result.specialties,
        canEdit: result.canEdit,
      });
    },
    SPECIALTIES_READ_FAILED,
  );
