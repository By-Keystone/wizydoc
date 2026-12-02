"use server";

import { sessionApi } from "@/lib/api/session";
import { clearCognitoSession } from "@/lib/auth/cognito-session";
import { COOKIE_NAMES } from "@/lib/auth/cookies";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";

/**
 * Cierra la sesión de Cognito (D-6 de docs/features/onboarding-por-pasos/plan.md).
 * Sólo se pinta con `BACKEND=serverless`; con Better Auth cierra `authClient`.
 */
export async function signOutAction(): Promise<void> {
  const cookieStore = await cookies();
  const refreshToken = cookieStore.get(COOKIE_NAMES.refreshToken)?.value;
  if (refreshToken) {
    try {
      await sessionApi.signOut(refreshToken);
    } catch {
      // La persona quiso salir: se borran las cookies igual. Si Cognito falló,
      // el refresh token sirve hasta que vence (riesgo de la spec de sign-in).
      console.error("[sign-out]", { reason: "revoke-failed" });
    }
  }

  await clearCognitoSession();
  cookieStore.delete(COOKIE_NAMES.resourceId);
  cookieStore.delete(COOKIE_NAMES.resourceType);
  redirect("/login");
}
