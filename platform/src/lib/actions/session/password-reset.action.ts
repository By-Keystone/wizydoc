"use server";

import { ApiError } from "@/lib/api/errors";
import { sessionApi } from "@/lib/api/session";
import { isServerlessBackend } from "@/lib/backend";
import z from "zod";

// Recuperar la contraseña con `BACKEND=serverless`
// (docs/features/recuperar-contrasena-serverless, D-1). Sin él, las pantallas
// siguen con Better Auth y estas actions no se usan.

const BAD_REQUEST = 400;
const INTERNAL_SERVER_ERROR = 500;
const TOO_MANY_REQUESTS = 429;
const INVALID_TOKEN = "INVALID_TOKEN";
const MAX_INPUT_LENGTH = 512;

const textSchema = z.string().max(MAX_INPUT_LENGTH);

export type RequestPasswordResetResult =
  | { kind: "sent" }
  | { kind: "too-many" }
  | { kind: "failed" };

export async function requestPasswordResetAction(
  email: string,
): Promise<RequestPasswordResetResult> {
  const parsed = textSchema.safeParse(email);
  if (!isServerlessBackend() || !parsed.success) return { kind: "failed" };
  try {
    // El mismo 202 exista o no la cuenta: no hay nada más que leer.
    await sessionApi.requestPasswordReset(parsed.data);
    return { kind: "sent" };
  } catch (error) {
    if (error instanceof ApiError && error.status === TOO_MANY_REQUESTS) {
      return { kind: "too-many" };
    }
    // El formulario valida el correo antes: un 400 aquí es un error más.
    console.error("[password-reset] falló el pedido del enlace", {
      httpStatus: error instanceof ApiError ? error.status : undefined,
    });
    return { kind: "failed" };
  }
}

/** Nunca lleva el token: el navegador ya lo tiene y no hace falta devolverlo. */
export type ResetPasswordResult =
  | { kind: "changed" }
  | { kind: "invalid-token" }
  | { kind: "invalid-password"; message: string }
  | { kind: "too-many" }
  | { kind: "failed"; message?: string };

export async function resetPasswordAction(
  token: string,
  newPassword: string,
): Promise<ResetPasswordResult> {
  const parsed = z
    .object({ token: textSchema, newPassword: textSchema })
    .safeParse({ token, newPassword });
  if (!isServerlessBackend() || !parsed.success) return { kind: "failed" };
  try {
    await sessionApi.resetPassword(parsed.data.token, parsed.data.newPassword);
    return { kind: "changed" };
  } catch (error) {
    if (!(error instanceof ApiError)) {
      console.error("[password-reset] falló guardar la contraseña", {
        errorName: error instanceof Error ? error.name : typeof error,
      });
      return { kind: "failed" };
    }
    if (error.status === BAD_REQUEST && error.code === INVALID_TOKEN) {
      return { kind: "invalid-token" };
    }
    if (error.status === BAD_REQUEST && error.message) {
      return { kind: "invalid-password", message: error.message };
    }
    if (error.status === TOO_MANY_REQUESTS) return { kind: "too-many" };
    console.error("[password-reset] falló guardar la contraseña", {
      httpStatus: error.status,
    });
    // Sólo el 500 de backend-infra dice si la contraseña cambió y qué hacer:
    // los 502 a 504 los responde el gateway, en inglés.
    return {
      kind: "failed",
      message:
        error.status === INTERNAL_SERVER_ERROR && error.message
          ? error.message
          : undefined,
    };
  }
}
