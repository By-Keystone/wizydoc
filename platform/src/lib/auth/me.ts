import "server-only";

import { cache } from "react";
import { cookies, headers } from "next/headers";
import { ApiError } from "@/lib/api/errors";
import { type BackendMe, meApi } from "@/lib/api/me";
import { isServerlessBackend } from "@/lib/backend";
import { COOKIE_NAMES } from "./cookies";
import type { OnboardingStep } from "./onboarding-step";

export interface Me {
  id: string;
  email: string;
  name: string;
  lastName: string;
  role: string;
  confirmed: boolean;
  onboardingCompleted: boolean;
  /** `null` con el api, que no tiene pasos; el paso calculado con `serverless`. */
  onboardingStep: OnboardingStep | null;
  /** Para llenar «Tus datos» al volver con «Atrás»; `null` con el api. */
  phone: string | null;
  treatment: string | null;
  accountId: string | null;
  isAccountOwner: boolean;
}

const API_URL = process.env.API_URL;
const UNAUTHORIZED = 401;
// Justo después de crear la cuenta, `GET /api/me` puede responder 401 porque
// el índice `GSI2` de DynamoDB, que lleva del `sub` al usuario, va atrasado.
// Un reintento tras una espera corta lo cubre
// (`backend-infra/docs/spec/session/plan.md`).
const ME_ATTEMPTS = 2;
const ME_RETRY_DELAY_MS = 250;

/**
 * Perfil del usuario autenticado. Con `BACKEND=serverless` lo lee de
 * `backend-infra` con el ID token de Cognito; si no, del api con la cookie de
 * Better Auth. Cacheado por request via React `cache()`.
 */
export const getMe = cache(
  async (): Promise<Me | null> =>
    isServerlessBackend() ? getServerlessMe() : getApiMe(),
);

async function getApiMe(): Promise<Me | null> {
  const cookie = (await headers()).get("cookie") ?? "";
  if (!cookie) return null;

  try {
    const response = await fetch(`${API_URL}/user/me`, {
      headers: { cookie },
    });
    if (!response.ok) return null;
    const me = (await response.json()) as Omit<
      Me,
      "onboardingStep" | "phone" | "treatment"
    >;
    return { ...me, onboardingStep: null, phone: null, treatment: null };
  } catch {
    return null;
  }
}

async function getServerlessMe(): Promise<Me | null> {
  if (!(await cookies()).has(COOKIE_NAMES.idToken)) return null;

  for (let attempt = 1; attempt <= ME_ATTEMPTS; attempt++) {
    if (attempt > 1) {
      await new Promise((resolve) => setTimeout(resolve, ME_RETRY_DELAY_MS));
    }
    try {
      return toMe(await meApi.get());
    } catch (error) {
      const isUnauthorized =
        error instanceof ApiError && error.status === UNAUTHORIZED;
      if (!isUnauthorized) return null;
    }
  }
  return null;
}

// Se mapea al `Me` de hoy para no tocar a sus consumidores (D-3 del plan).
// `confirmed` es siempre `true` porque Cognito sólo entrega tokens a cuentas
// confirmadas, y `role` es `USER` porque el backend nuevo no tiene rol global.
function toMe(me: BackendMe): Me {
  return {
    id: me.id,
    email: me.email,
    name: me.givenName ?? "",
    lastName: me.familyName ?? "",
    role: "USER",
    confirmed: true,
    onboardingCompleted: me.onboardingStep === "COMPLETED",
    onboardingStep: me.onboardingStep,
    phone: me.phone,
    treatment: me.treatment,
    accountId: me.accountId,
    isAccountOwner: me.isAccountOwner,
  };
}
