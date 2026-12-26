import { setTimeout as sleep } from "node:timers/promises";
import { errorName } from "../../../errors";
import {
  type ApiGatewayEvent,
  type ApiGatewayResult,
  acceptedResponse,
  HTTP_STATUS,
  messageResponse,
  parseJsonBody,
  readIpAddress,
} from "../../../http/api-gateway";
import { INVALID_REQUEST } from "../../../http/messages";
import type { IIpRateLimit } from "../application/ports/ip-rate-limit.port";
import {
  type RequestPasswordResetUseCase,
  requestPasswordResetInputSchema,
} from "../application/request-password-reset.usecase";
import {
  PASSWORD_RESET_REQUEST_FAILED,
  TOO_MANY_ATTEMPTS,
} from "./http-messages";

/**
 * El 202 tarda al menos esto, exista o no la cuenta: una Lambda no puede
 * mandar el correo después de responder, y la demora del envío revelaría qué
 * correos tienen cuenta (docs/spec/password-reset).
 */
export const PASSWORD_RESET_MINIMUM_RESPONSE_MS = 1000;

export interface RequestPasswordResetHttpDependencies {
  sendAttempts: IIpRateLimit;
  requestPasswordReset: Pick<RequestPasswordResetUseCase, "execute">;
  /** Reemplazable en las pruebas. */
  wait?: (milliseconds: number) => Promise<unknown>;
  nowInMilliseconds?: () => number;
}

export const handleRequestPasswordReset = async (
  event: ApiGatewayEvent,
  {
    sendAttempts,
    requestPasswordReset,
    wait = sleep,
    nowInMilliseconds = Date.now,
  }: RequestPasswordResetHttpDependencies,
): Promise<ApiGatewayResult> => {
  const startedAt = nowInMilliseconds();
  const parsed = requestPasswordResetInputSchema.safeParse(
    parseJsonBody(event.body),
  );
  if (!parsed.success) {
    return messageResponse(
      HTTP_STATUS.BAD_REQUEST,
      parsed.error.issues[0]?.message ?? INVALID_REQUEST,
    );
  }

  // También el 500: un fallo del envío sólo puede pasar si la cuenta existe.
  const waitMinimum = async () => {
    const elapsed = nowInMilliseconds() - startedAt;
    if (elapsed < PASSWORD_RESET_MINIMUM_RESPONSE_MS) {
      await wait(PASSWORD_RESET_MINIMUM_RESPONSE_MS - elapsed);
    }
  };

  try {
    if (!(await sendAttempts.tryRegister(readIpAddress(event)))) {
      return messageResponse(HTTP_STATUS.TOO_MANY_REQUESTS, TOO_MANY_ATTEMPTS);
    }

    await requestPasswordReset.execute(parsed.data);
    await waitMinimum();
    return acceptedResponse();
  } catch (error) {
    await waitMinimum();
    // Sólo el nombre del error: ni el correo ni el token.
    console.error(
      "[password-reset] falló el pedido del enlace:",
      errorName(error),
    );
    return messageResponse(
      HTTP_STATUS.INTERNAL_SERVER_ERROR,
      PASSWORD_RESET_REQUEST_FAILED,
    );
  }
};
