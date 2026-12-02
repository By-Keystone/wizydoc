"use server";

import { ApiError } from "@/lib/api/errors";
import { sessionApi } from "@/lib/api/session";
import { isServerlessBackend } from "@/lib/backend";
import { saveCognitoSession } from "@/lib/auth/cognito-session";
import { safeInternalPath } from "@/lib/auth/safe-internal-path";
import { redirect } from "next/navigation";
import z from "zod";

const UNAUTHORIZED = 401;
const TOO_MANY_REQUESTS = 429;

/** El formulario elige el texto: así el login dice lo mismo con los dos backends. */
export type SignInFailure =
  | "wrong-credentials"
  | "too-many-attempts"
  | "failed";

const credentialsSchema = z.object({
  email: z.email(),
  password: z.string().min(1),
});

/**
 * Inicia sesión contra `backend-infra` con `BACKEND=serverless` (D-5 de
 * docs/features/sesion-cognito/plan.md). Si sale bien, no vuelve: redirige al
 * destino o a `/`, que lleva al onboarding o al panel según el paso.
 */
export async function signInAction(
  email: string,
  password: string,
  callbackUrl?: string,
): Promise<SignInFailure> {
  if (!isServerlessBackend()) return "failed";
  const credentials = credentialsSchema.safeParse({ email, password });
  if (!credentials.success) return "wrong-credentials";

  try {
    await saveCognitoSession(
      await sessionApi.signIn(
        credentials.data.email,
        credentials.data.password,
      ),
    );
  } catch (error) {
    if (error instanceof ApiError && error.status === UNAUTHORIZED) {
      return "wrong-credentials";
    }
    if (error instanceof ApiError && error.status === TOO_MANY_REQUESTS) {
      return "too-many-attempts";
    }
    console.error("[sign-in]", {
      httpStatus: error instanceof ApiError ? error.status : undefined,
      errorName: error instanceof Error ? error.name : typeof error,
    });
    return "failed";
  }

  redirect(safeInternalPath(callbackUrl) ?? "/");
}
