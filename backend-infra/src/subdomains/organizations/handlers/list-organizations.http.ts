import type { AuthorizeRequestUseCase } from "../../../authorization/application/authorize-request.usecase";
import { handlePrivateRoute } from "../../../authorization/handlers/private-route";
import {
  type ApiGatewayResult,
  noStoreJsonResponse,
  type PrivateApiGatewayEvent,
} from "../../../http/api-gateway";
import type { ListOrganizationsUseCase } from "../application/list-organizations.usecase";
import { ORGANIZATIONS_FAILED } from "./http-messages";

export interface ListOrganizationsHttpDependencies {
  authorizeRequest: Pick<AuthorizeRequestUseCase, "execute">;
  listOrganizations: Pick<ListOrganizationsUseCase, "execute">;
}

export const handleListOrganizations = (
  event: PrivateApiGatewayEvent,
  { authorizeRequest, listOrganizations }: ListOrganizationsHttpDependencies,
): Promise<ApiGatewayResult> =>
  handlePrivateRoute(
    event,
    authorizeRequest,
    async ({ memberships }) =>
      noStoreJsonResponse({
        organizations: await listOrganizations.execute(memberships),
      }),
    ORGANIZATIONS_FAILED,
  );
