import type { AuthorizeRequestUseCase } from "../../../authorization/application/authorize-request.usecase";
import { handlePrivateRoute } from "../../../authorization/handlers/private-route";
import {
  type ApiGatewayResult,
  jsonResponse,
  HTTP_STATUS,
  type PrivateApiGatewayEvent,
} from "../../../http/api-gateway";
import { SPECIALTIES } from "../../../specialties";
import { SPECIALTY_LIST_FAILED } from "./http-messages";

export interface ListSpecialtiesHttpDependencies {
  authorizeRequest: Pick<AuthorizeRequestUseCase, "execute">;
}

// La lista fija de WizyDoc (docs/spec/doctor-specialties/spec.md). Pide la
// sesión, pero no el onboarding: «Tu consultorio» la necesita.
export const handleListSpecialties = (
  event: PrivateApiGatewayEvent,
  { authorizeRequest }: ListSpecialtiesHttpDependencies,
): Promise<ApiGatewayResult> =>
  handlePrivateRoute(
    event,
    authorizeRequest,
    async () => jsonResponse(HTTP_STATUS.OK, { specialties: SPECIALTIES }),
    SPECIALTY_LIST_FAILED,
  );
