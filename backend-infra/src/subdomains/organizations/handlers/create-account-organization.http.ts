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
  type CreateAccountOrganizationUseCase,
  createAccountOrganizationInputSchema,
} from "../application/create-account-organization.usecase";
import {
  ACCOUNT_ORGANIZATION_FAILED,
  NOT_ORGANIZATION_ADMIN,
  ORGANIZATION_NAME_TAKEN,
} from "./http-messages";

export interface CreateAccountOrganizationHttpDependencies {
  authorizeRequest: Pick<AuthorizeRequestUseCase, "execute">;
  createAccountOrganization: Pick<CreateAccountOrganizationUseCase, "execute">;
}

export const handleCreateAccountOrganization = async (
  event: PrivateApiGatewayEvent,
  {
    authorizeRequest,
    createAccountOrganization,
  }: CreateAccountOrganizationHttpDependencies,
): Promise<ApiGatewayResult> => {
  const parsed = createAccountOrganizationInputSchema.safeParse(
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
    async ({ user, memberships }) => {
      const result = await createAccountOrganization.execute(
        user,
        memberships,
        parsed.data,
      );
      switch (result.kind) {
        case "not-allowed":
          return messageResponse(HTTP_STATUS.FORBIDDEN, NOT_ORGANIZATION_ADMIN);
        case "name-taken":
          return messageResponse(HTTP_STATUS.CONFLICT, ORGANIZATION_NAME_TAKEN);
        case "created":
          return jsonResponse(HTTP_STATUS.CREATED, {
            organizationId: result.organizationId,
          });
      }
    },
    ACCOUNT_ORGANIZATION_FAILED,
  );
};
