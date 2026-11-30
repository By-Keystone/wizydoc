import type { AuthorizeRequestUseCase } from "../../../authorization/application/authorize-request.usecase";
import { handlePrivateRoute } from "../../../authorization/handlers/private-route";
import {
  type ApiGatewayResult,
  noStoreJsonResponse,
  type PrivateApiGatewayEvent,
} from "../../../http/api-gateway";
import type { GetMeUseCase } from "../application/get-me.usecase";

export interface MeHttpDependencies {
  authorizeRequest: Pick<AuthorizeRequestUseCase, "execute">;
  getMe: Pick<GetMeUseCase, "execute">;
}

export const handleMe = (
  event: PrivateApiGatewayEvent,
  { authorizeRequest, getMe }: MeHttpDependencies,
): Promise<ApiGatewayResult> =>
  handlePrivateRoute(event, authorizeRequest, async ({ user, memberships }) =>
    noStoreJsonResponse(await getMe.execute({ user, memberships })),
  );
