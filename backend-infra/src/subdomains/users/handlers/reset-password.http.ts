import { errorName } from "../../../errors";
import {
  type ApiGatewayEvent,
  type ApiGatewayResult,
  HTTP_STATUS,
  jsonResponse,
  messageResponse,
  noContentResponse,
  parseJsonBody,
  readIpAddress,
} from "../../../http/api-gateway";
import { INVALID_REQUEST } from "../../../http/messages";
import type { IIpRateLimit } from "../application/ports/ip-rate-limit.port";
import {
  type ResetPasswordUseCase,
  resetPasswordInputSchema,
} from "../application/reset-password.usecase";
import {
  PASSWORD_CHANGED_WITHOUT_SIGN_OUT,
  PASSWORD_RESET_FAILED,
  PASSWORD_RESET_INVALID_TOKEN,
  PASSWORD_RESET_INVALID_TOKEN_CODE,
  TOO_MANY_ATTEMPTS,
} from "./http-messages";

export interface ResetPasswordHttpDependencies {
  attempts: IIpRateLimit;
  resetPassword: Pick<ResetPasswordUseCase, "execute">;
}

export const handleResetPassword = async (
  event: ApiGatewayEvent,
  { attempts, resetPassword }: ResetPasswordHttpDependencies,
): Promise<ApiGatewayResult> => {
  try {
    if (!(await attempts.tryRegister(readIpAddress(event)))) {
      return messageResponse(HTTP_STATUS.TOO_MANY_REQUESTS, TOO_MANY_ATTEMPTS);
    }

    // Una contraseña que no cumple las reglas no llega a gastar el enlace.
    const parsed = resetPasswordInputSchema.safeParse(
      parseJsonBody(event.body),
    );
    if (!parsed.success) {
      return messageResponse(
        HTTP_STATUS.BAD_REQUEST,
        parsed.error.issues[0]?.message ?? INVALID_REQUEST,
      );
    }

    const outcome = await resetPassword.execute(parsed.data);
    switch (outcome) {
      case "changed":
        return noContentResponse();
      case "invalid-token":
        return jsonResponse(HTTP_STATUS.BAD_REQUEST, {
          message: PASSWORD_RESET_INVALID_TOKEN,
          code: PASSWORD_RESET_INVALID_TOKEN_CODE,
        });
      case "changed-without-sign-out":
        console.error(
          "[password-reset] la contraseña cambió, pero no se cerraron las sesiones",
        );
        return messageResponse(
          HTTP_STATUS.INTERNAL_SERVER_ERROR,
          PASSWORD_CHANGED_WITHOUT_SIGN_OUT,
        );
    }
  } catch (error) {
    // Sólo el nombre del error: ni el token ni la contraseña.
    console.error(
      "[password-reset] falló guardar la contraseña:",
      errorName(error),
    );
    return messageResponse(
      HTTP_STATUS.INTERNAL_SERVER_ERROR,
      PASSWORD_RESET_FAILED,
    );
  }
};
