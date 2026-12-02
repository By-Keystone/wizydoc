import type { AuthorizeRequestUseCase } from "../../../authorization/application/authorize-request.usecase";
import { handlePrivateRoute } from "../../../authorization/handlers/private-route";
import {
  type ApiGatewayResult,
  HTTP_STATUS,
  jsonResponse,
  type PrivateApiGatewayEvent,
} from "../../../http/api-gateway";
import type { CompleteOnboardingUseCase } from "../application/complete-onboarding.usecase";
import {
  COMPLETE_ONBOARDING_FAILED,
  ONBOARDING_STEP_MISSING,
} from "./http-messages";

export interface CompleteOnboardingHttpDependencies {
  authorizeRequest: Pick<AuthorizeRequestUseCase, "execute">;
  completeOnboarding: Pick<CompleteOnboardingUseCase, "execute">;
}

export const handleCompleteOnboarding = (
  event: PrivateApiGatewayEvent,
  { authorizeRequest, completeOnboarding }: CompleteOnboardingHttpDependencies,
): Promise<ApiGatewayResult> =>
  handlePrivateRoute(
    event,
    authorizeRequest,
    async ({ user, memberships }) => {
      const result = await completeOnboarding.execute({ user, memberships });
      if (result.kind === "missing-step") {
        return jsonResponse(HTTP_STATUS.CONFLICT, {
          message: ONBOARDING_STEP_MISSING,
          onboardingStep: result.onboardingStep,
        });
      }
      return jsonResponse(HTTP_STATUS.OK, { onboardingStep: "COMPLETED" });
    },
    COMPLETE_ONBOARDING_FAILED,
  );
