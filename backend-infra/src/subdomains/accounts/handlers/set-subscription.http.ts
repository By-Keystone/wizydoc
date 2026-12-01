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
import { INVALID_REQUEST } from "../../../http/messages";
import {
  type SetSubscriptionUseCase,
  setSubscriptionInputSchema,
} from "../application/set-subscription.usecase";
import { NOT_ACCOUNT_OWNER, PLAN_FAILED } from "./http-messages";

export interface SetSubscriptionHttpDependencies {
  authorizeRequest: Pick<AuthorizeRequestUseCase, "execute">;
  setSubscription: Pick<SetSubscriptionUseCase, "execute">;
}

export const handleSetSubscription = async (
  event: PrivateApiGatewayEvent,
  { authorizeRequest, setSubscription }: SetSubscriptionHttpDependencies,
): Promise<ApiGatewayResult> => {
  const parsed = setSubscriptionInputSchema.safeParse(
    parseJsonBody(event.body),
  );
  if (!parsed.success) {
    return messageResponse(
      HTTP_STATUS.BAD_REQUEST,
      parsed.error.issues[0]?.message ?? INVALID_REQUEST,
    );
  }

  return handlePrivateRoute(
    event,
    authorizeRequest,
    async ({ user }) => {
      const outcome = await setSubscription.execute(user, parsed.data.plan);
      switch (outcome.kind) {
        case "not-account-owner":
          return messageResponse(HTTP_STATUS.FORBIDDEN, NOT_ACCOUNT_OWNER);
        case "saved":
          return jsonResponse(HTTP_STATUS.OK, { plan: outcome.plan });
      }
    },
    PLAN_FAILED,
  );
};
