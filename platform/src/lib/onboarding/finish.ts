import "server-only";

import type { ActionState } from "@/lib/actions/types";
import { ApiError } from "@/lib/api/errors";
import { serverlessOrganizationsApi } from "@/lib/api/organizations/serverless";
import { usersApi } from "@/lib/api/users";
import { COOKIE_NAMES } from "@/lib/auth/cookies";
import { getMe } from "@/lib/auth/me";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { FINISH_ONBOARDING_ERROR } from "./messages";

const UNAUTHORIZED = 401;
const CONFLICT = 409;

/**
 * La sede del onboarding: la primera de la primera organización, porque el
 * onboarding crea una sola (D-19 de docs/features/onboarding-por-pasos/plan.md).
 * Se calcula en el servidor, no se recibe del navegador.
 */
export async function onboardingClinicId(): Promise<string | null> {
  const [organization] = await serverlessOrganizationsApi.list();
  return organization?.clinics[0]?.id ?? null;
}

/** El fallo de un pedido al backend en un paso: a `/login` si venció la sesión. */
export function logAndRedirectOnExpiredSession(
  error: unknown,
  logLabel: string,
): void {
  if (error instanceof ApiError && error.status === UNAUTHORIZED) {
    redirect("/login");
  }
  console.error(logLabel, {
    httpStatus: error instanceof ApiError ? error.status : undefined,
    errorName: error instanceof Error ? error.name : typeof error,
  });
}

/**
 * Termina el onboarding y entra a Inicio de la sede (D-20 y D-21). Si sale
 * bien no vuelve. Con un paso obligatorio pendiente (409), vuelve a
 * `/onboarding`, que lo muestra.
 */
export async function finishOnboarding(clinicId: string): Promise<ActionState> {
  // Antes de terminar: si `/api/me` fallara después, quien ya terminó iría a
  // `/login` sin motivo. El `accountId` no cambia al terminar.
  const me = await getMe();
  if (!me?.accountId) {
    return { status: "error", message: FINISH_ONBOARDING_ERROR };
  }

  try {
    await usersApi.completeOnboarding();
  } catch (error) {
    if (error instanceof ApiError && error.status === CONFLICT) {
      redirect("/onboarding");
    }
    logAndRedirectOnExpiredSession(error, "[finish-onboarding]");
    return { status: "error", message: FINISH_ONBOARDING_ERROR };
  }

  // Como «Entrar» en `/select`: `/` y `/login` llevan a esta sede después.
  const cookieStore = await cookies();
  const options = { httpOnly: false, sameSite: "lax", path: "/" } as const;
  cookieStore.set(COOKIE_NAMES.resourceId, clinicId, options);
  cookieStore.set(COOKIE_NAMES.resourceType, "CLINIC", options);

  redirect(`/account/${me.accountId}/clinic/${clinicId}/dashboard`);
}
