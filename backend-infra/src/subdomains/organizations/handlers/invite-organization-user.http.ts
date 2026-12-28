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
  type InviteOrganizationUserUseCase,
  inviteOrganizationUserBodySchema,
} from "../application/invite-organization-user.usecase";
import {
  CONCURRENT_ASSIGNMENT,
  INVITE_FAILED,
  OTHER_ACCOUNT_EMAIL,
  OWN_ROLE_FIXED,
  OWNER_ROLE_FIXED,
} from "./http-messages";

export interface InviteOrganizationUserHttpDependencies {
  authorizeRequest: Pick<AuthorizeRequestUseCase, "execute">;
  inviteOrganizationUser: Pick<InviteOrganizationUserUseCase, "execute">;
}

export const handleInviteOrganizationUser = async (
  event: PrivateApiGatewayEvent,
  {
    authorizeRequest,
    inviteOrganizationUser,
  }: InviteOrganizationUserHttpDependencies,
): Promise<ApiGatewayResult> => {
  // El cuerpo se valida antes que la sesión: uno inválido no cuesta lecturas.
  const body = inviteOrganizationUserBodySchema.safeParse(
    parseJsonBody(event.body),
  );
  if (!body.success) {
    return messageResponse(
      HTTP_STATUS.BAD_REQUEST,
      body.error.issues[0]?.message ?? INVALID_REQUEST,
    );
  }
  return handlePrivateRoute(
    event,
    authorizeRequest,
    async ({ user, membership }) => {
      // La policy ya comprobó que es `ADMIN` de esta organización.
      if (!membership) throw new Error("La policy no resolvió la membership");
      const result = await inviteOrganizationUser.execute({
        accountId: membership.accountId,
        organizationId: membership.resourceId,
        invitedBy: user.id,
        body: body.data,
      });
      switch (result.kind) {
        case "assigned": {
          const { kind: _kind, ...response } = result;
          return jsonResponse(HTTP_STATUS.OK, response);
        }
        case "other-account":
          return messageResponse(
            HTTP_STATUS.UNPROCESSABLE_ENTITY,
            OTHER_ACCOUNT_EMAIL,
          );
        case "own-role":
          return messageResponse(HTTP_STATUS.CONFLICT, OWN_ROLE_FIXED);
        case "owner-role":
          return messageResponse(HTTP_STATUS.CONFLICT, OWNER_ROLE_FIXED);
        case "conflict":
          return messageResponse(HTTP_STATUS.CONFLICT, CONCURRENT_ASSIGNMENT);
      }
    },
    INVITE_FAILED,
  );
};
