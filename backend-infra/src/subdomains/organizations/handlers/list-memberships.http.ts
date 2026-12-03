import type { AuthorizeRequestUseCase } from "../../../authorization/application/authorize-request.usecase";
import { handlePrivateRoute } from "../../../authorization/handlers/private-route";
import {
  type ApiGatewayResult,
  noStoreJsonResponse,
  type PrivateApiGatewayEvent,
} from "../../../http/api-gateway";
import type { ListMembershipsUseCase } from "../application/list-memberships.usecase";
import { MEMBERSHIPS_FAILED } from "./http-messages";

export interface ListMembershipsHttpDependencies {
  authorizeRequest: Pick<AuthorizeRequestUseCase, "execute">;
  listMemberships: Pick<ListMembershipsUseCase, "execute">;
}

export const handleListMemberships = (
  event: PrivateApiGatewayEvent,
  { authorizeRequest, listMemberships }: ListMembershipsHttpDependencies,
): Promise<ApiGatewayResult> =>
  handlePrivateRoute(
    event,
    authorizeRequest,
    async ({ user, memberships }) =>
      noStoreJsonResponse({
        organizations: await listMemberships.execute(user, memberships),
      }),
    MEMBERSHIPS_FAILED,
  );
