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
  type CreateOrganizationUseCase,
  createOrganizationInputSchema,
} from "../application/create-organization.usecase";
import {
  NOT_ACCOUNT_OWNER,
  ORGANIZATION_FAILED,
  ORGANIZATION_IN_FLIGHT,
  ORGANIZATION_NAME_TAKEN,
} from "./http-messages";

export interface CreateOrganizationHttpDependencies {
  authorizeRequest: Pick<AuthorizeRequestUseCase, "execute">;
  createOrganization: Pick<CreateOrganizationUseCase, "execute">;
}

export const handleCreateOrganization = async (
  event: PrivateApiGatewayEvent,
  { authorizeRequest, createOrganization }: CreateOrganizationHttpDependencies,
): Promise<ApiGatewayResult> => {
  const parsed = createOrganizationInputSchema.safeParse(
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
      const result = await createOrganization.execute(user, parsed.data);
      switch (result.kind) {
        case "not-account-owner":
          return messageResponse(HTTP_STATUS.FORBIDDEN, NOT_ACCOUNT_OWNER);
        case "in-flight":
          return messageResponse(HTTP_STATUS.CONFLICT, ORGANIZATION_IN_FLIGHT);
        case "name-taken":
          return messageResponse(HTTP_STATUS.CONFLICT, ORGANIZATION_NAME_TAKEN);
        case "created":
          return jsonResponse(HTTP_STATUS.CREATED, {
            organizationId: result.organizationId,
            clinicId: result.clinicId,
          });
      }
    },
    ORGANIZATION_FAILED,
  );
};
