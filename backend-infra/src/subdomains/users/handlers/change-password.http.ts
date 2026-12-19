import type { AuthorizeRequestUseCase } from "../../../authorization/application/authorize-request.usecase";
import { handlePrivateRoute } from "../../../authorization/handlers/private-route";
import {
  type ApiGatewayResult,
  HTTP_STATUS,
  jsonResponse,
  messageResponse,
  noStoreJsonResponse,
  type PrivateApiGatewayEvent,
  parseJsonBody,
} from "../../../http/api-gateway";
import { INVALID_REQUEST } from "../../../http/messages";
import {
  type ChangePasswordUseCase,
  changePasswordInputSchema,
} from "../application/change-password.usecase";
import {
  CHANGE_PASSWORD_FAILED,
  PASSWORD_CHANGED_WITHOUT_SIGN_OUT,
  TOO_MANY_ATTEMPTS,
  WRONG_CURRENT_PASSWORD,
  WRONG_CURRENT_PASSWORD_CODE,
} from "./http-messages";

export interface ChangePasswordHttpDependencies {
  authorizeRequest: Pick<AuthorizeRequestUseCase, "execute">;
  changePassword: Pick<ChangePasswordUseCase, "execute">;
}

// Las contraseñas no se registran nunca: los errores sólo dejan su nombre
// (`handlePrivateRoute`), y la entrada no se toca fuera del caso de uso.
export const handleChangePassword = async (
  event: PrivateApiGatewayEvent,
  { authorizeRequest, changePassword }: ChangePasswordHttpDependencies,
): Promise<ApiGatewayResult> => {
  const parsed = changePasswordInputSchema.safeParse(parseJsonBody(event.body));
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
      const outcome = await changePassword.execute(user, parsed.data);
      switch (outcome.kind) {
        case "changed":
          return noStoreJsonResponse(outcome.session);
        case "wrong-current-password":
          // No es 401: platform lo muestra bajo su campo, no como sesión vencida.
          return jsonResponse(HTTP_STATUS.BAD_REQUEST, {
            message: WRONG_CURRENT_PASSWORD,
            code: WRONG_CURRENT_PASSWORD_CODE,
          });
        case "locked-out":
          return messageResponse(
            HTTP_STATUS.TOO_MANY_REQUESTS,
            TOO_MANY_ATTEMPTS,
          );
        case "changed-without-sign-out":
          return messageResponse(
            HTTP_STATUS.INTERNAL_SERVER_ERROR,
            PASSWORD_CHANGED_WITHOUT_SIGN_OUT,
          );
      }
    },
    CHANGE_PASSWORD_FAILED,
  );
};
