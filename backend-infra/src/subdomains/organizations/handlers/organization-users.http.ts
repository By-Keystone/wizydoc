import type { ULID } from "ulid";
import type { AuthorizeRequestUseCase } from "../../../authorization/application/authorize-request.usecase";
import { handlePrivateRoute } from "../../../authorization/handlers/private-route";
import {
  type ApiGatewayResult,
  noStoreJsonResponse,
  type PrivateApiGatewayEvent,
} from "../../../http/api-gateway";
import type { ListClinicUsersUseCase } from "../application/list-clinic-users.usecase";
import type { ListOrganizationUsersUseCase } from "../application/list-organization-users.usecase";
import { USERS_READ_FAILED } from "./http-messages";

type Authorize = Pick<AuthorizeRequestUseCase, "execute">;

// La policy ya comprobó que la persona es `ADMIN` del recurso del camino, y de
// qué tipo es: su id es el de la membership.
const resourceOf = (membership: { resourceId: ULID } | undefined): ULID => {
  if (!membership) throw new Error("La policy no resolvió la membership");
  return membership.resourceId;
};

export const handleListClinicUsers = (
  event: PrivateApiGatewayEvent,
  {
    authorizeRequest,
    listClinicUsers,
  }: {
    authorizeRequest: Authorize;
    listClinicUsers: Pick<ListClinicUsersUseCase, "execute">;
  },
): Promise<ApiGatewayResult> =>
  handlePrivateRoute(
    event,
    authorizeRequest,
    async ({ membership }) =>
      noStoreJsonResponse(
        await listClinicUsers.execute(resourceOf(membership)),
      ),
    USERS_READ_FAILED,
  );

export const handleListOrganizationUsers = (
  event: PrivateApiGatewayEvent,
  {
    authorizeRequest,
    listOrganizationUsers,
  }: {
    authorizeRequest: Authorize;
    listOrganizationUsers: Pick<ListOrganizationUsersUseCase, "execute">;
  },
): Promise<ApiGatewayResult> =>
  handlePrivateRoute(
    event,
    authorizeRequest,
    async ({ membership }) =>
      noStoreJsonResponse(
        await listOrganizationUsers.execute(resourceOf(membership)),
      ),
    USERS_READ_FAILED,
  );
