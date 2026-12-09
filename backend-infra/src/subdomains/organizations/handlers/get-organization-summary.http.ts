import type { AuthorizeRequestUseCase } from "../../../authorization/application/authorize-request.usecase";
import { handlePrivateRoute } from "../../../authorization/handlers/private-route";
import {
  type ApiGatewayResult,
  noStoreJsonResponse,
  type PrivateApiGatewayEvent,
} from "../../../http/api-gateway";
import type { GetOrganizationSummaryUseCase } from "../application/get-organization-summary.usecase";
import { ORGANIZATION_SUMMARY_FAILED } from "./http-messages";

export interface GetOrganizationSummaryHttpDependencies {
  authorizeRequest: Pick<AuthorizeRequestUseCase, "execute">;
  getOrganizationSummary: Pick<GetOrganizationSummaryUseCase, "execute">;
}

export const handleGetOrganizationSummary = (
  event: PrivateApiGatewayEvent,
  {
    authorizeRequest,
    getOrganizationSummary,
  }: GetOrganizationSummaryHttpDependencies,
): Promise<ApiGatewayResult> =>
  handlePrivateRoute(
    event,
    authorizeRequest,
    // La policy ya comprobó que la persona es `ADMIN` de este recurso, que
    // es una organización: su id es el de la membership.
    async ({ membership }) => {
      if (!membership) throw new Error("La policy no resolvió la membership");
      return noStoreJsonResponse(
        await getOrganizationSummary.execute(membership.resourceId),
      );
    },
    ORGANIZATION_SUMMARY_FAILED,
  );
