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
  type InviteClinicUserUseCase,
  inviteClinicUserBodySchema,
} from "../application/invite-clinic-user.usecase";
import {
  CLINIC_ADMIN_ROLE_FIXED,
  CONCURRENT_ASSIGNMENT,
  DOCTOR_ASSIGNMENT_FORBIDDEN,
  INVITE_FAILED,
  OTHER_ACCOUNT_EMAIL,
  OWN_ROLE_FIXED,
  OWNER_ROLE_FIXED,
} from "./http-messages";

export interface InviteClinicUserHttpDependencies {
  authorizeRequest: Pick<AuthorizeRequestUseCase, "execute">;
  inviteClinicUser: Pick<InviteClinicUserUseCase, "execute">;
}

export const handleInviteClinicUser = async (
  event: PrivateApiGatewayEvent,
  { authorizeRequest, inviteClinicUser }: InviteClinicUserHttpDependencies,
): Promise<ApiGatewayResult> => {
  // El cuerpo se valida antes que la sesión: uno inválido no cuesta lecturas.
  const body = inviteClinicUserBodySchema.safeParse(parseJsonBody(event.body));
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
      // La policy ya comprobó que es `ADMIN` de esta sede, también heredado.
      if (!membership) throw new Error("La policy no resolvió la membership");
      const result = await inviteClinicUser.execute({
        accountId: membership.accountId,
        clinicId: membership.resourceId,
        invitedBy: user.id,
        body: body.data,
      });
      switch (result.kind) {
        case "assigned": {
          const { outcome, invitationSent, message } = result;
          return jsonResponse(HTTP_STATUS.OK, {
            outcome,
            invitationSent,
            message,
          });
        }
        case "doctor-forbidden":
          return messageResponse(
            HTTP_STATUS.FORBIDDEN,
            DOCTOR_ASSIGNMENT_FORBIDDEN,
          );
        case "other-account":
          return messageResponse(
            HTTP_STATUS.UNPROCESSABLE_ENTITY,
            OTHER_ACCOUNT_EMAIL,
          );
        case "clinic-admin":
          return messageResponse(HTTP_STATUS.CONFLICT, CLINIC_ADMIN_ROLE_FIXED);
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
