"use server";

import type { CognitoTokens } from "@/lib/api/backend/tokens";
import { ApiError } from "@/lib/api/errors";
import { sessionApi } from "@/lib/api/session";
import { saveCognitoSession } from "@/lib/auth/cognito-session";
import { isServerlessBackend } from "@/lib/backend";
import z, { ZodError } from "zod";

const BAD_REQUEST = 400;
const UNAUTHORIZED = 401;
const TOO_MANY_REQUESTS = 429;
const INTERNAL_SERVER_ERROR = 500;
// Los límites de backend-infra: así un argumento que no viene del formulario
// no llega al backend.
const MAXIMUM_PASSWORD_LENGTH = 256;
const WRONG_CURRENT_PASSWORD = "WRONG_CURRENT_PASSWORD";
const CHANGE_FAILED = "No pudimos cambiar tu contraseña. Vuelve a intentarlo.";
const CHANGED_WITHOUT_SESSION =
  "Cambiamos tu contraseña. Inicia sesión de nuevo con tu contraseña nueva.";

/**
 * Lo que la tarjeta necesita para decidir dónde mostrar cada error. Nunca
 * lleva tokens: la sesión nueva sólo va a las cookies `httpOnly` (D-2 de
 * docs/features/contrasena-serverless/plan.md).
 */
export type ChangePasswordResult =
  | { kind: "changed" }
  | { kind: "wrong-current-password" }
  | { kind: "invalid-new-password"; message: string }
  | { kind: "signed-out" }
  | { kind: "too-many-attempts" }
  | { kind: "failed"; message: string };

const passwordsSchema = z.object({
  currentPassword: z.string().min(1).max(MAXIMUM_PASSWORD_LENGTH),
  newPassword: z.string().min(1).max(MAXIMUM_PASSWORD_LENGTH),
});

export async function changePasswordAction(
  currentPassword: string,
  newPassword: string,
): Promise<ChangePasswordResult> {
  if (!isServerlessBackend()) return { kind: "failed", message: CHANGE_FAILED };

  const passwords = passwordsSchema.safeParse({ currentPassword, newPassword });
  if (!passwords.success) return { kind: "failed", message: CHANGE_FAILED };

  let tokens: CognitoTokens;
  try {
    tokens = await sessionApi.changePassword(
      passwords.data.currentPassword,
      passwords.data.newPassword,
    );
  } catch (error) {
    // Un ZodError sólo sale de leer un 200: la contraseña ya cambió.
    if (error instanceof ZodError) {
      console.error("[change-password] la sesión nueva no se pudo leer");
      return { kind: "failed", message: CHANGED_WITHOUT_SESSION };
    }
    if (!(error instanceof ApiError)) {
      console.error("[change-password]", {
        errorName: error instanceof Error ? error.name : typeof error,
      });
      return { kind: "failed", message: CHANGE_FAILED };
    }
    if (error.status === BAD_REQUEST && error.code === WRONG_CURRENT_PASSWORD) {
      return { kind: "wrong-current-password" };
    }
    if (error.status === BAD_REQUEST) {
      return {
        kind: "invalid-new-password",
        message: error.message || CHANGE_FAILED,
      };
    }
    if (error.status === UNAUTHORIZED) return { kind: "signed-out" };
    if (error.status === TOO_MANY_REQUESTS) {
      return { kind: "too-many-attempts" };
    }
    // Sólo el mensaje del 500 de backend-infra dice si la contraseña cambió y
    // qué hacer (D-3 del plan). Los demás, como los del gateway, vienen en
    // inglés o sin texto útil.
    console.error("[change-password]", { httpStatus: error.status });
    return {
      kind: "failed",
      message:
        error.status === INTERNAL_SERVER_ERROR && error.message
          ? error.message
          : CHANGE_FAILED,
    };
  }

  // backend-infra cerró todas las sesiones, también la de este dispositivo:
  // sin guardar la nueva, la persona saldría al vencer el ID token. Aquí la
  // contraseña ya cambió, así que un fallo no puede decir «vuelve a intentarlo».
  try {
    await saveCognitoSession(tokens);
  } catch (error) {
    console.error("[change-password] no se guardó la sesión nueva", {
      errorName: error instanceof Error ? error.name : typeof error,
    });
    return { kind: "failed", message: CHANGED_WITHOUT_SESSION };
  }
  return { kind: "changed" };
}
