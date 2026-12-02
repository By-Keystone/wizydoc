import "server-only";

import { cache } from "react";
import { userMembershipsApi } from "@/lib/api/memberships";
import { isServerlessBackend } from "@/lib/backend";
import { getMe } from "./me";

export type OnboardingMode = "new-account" | "finish-clinic";

// Sin organizaciones equivale a sin memberships: ninguna ruta borra la del dueño.
export const getOnboardingMode = cache(
  async (): Promise<OnboardingMode | null> => {
    const me = await getMe();
    if (!me) return null;
    if (!me.onboardingCompleted) return "new-account";
    // Con `serverless`, terminar el onboarding ya implica tener consultorio, y
    // el api, que es quien lista las memberships, no conoce a este usuario.
    if (isServerlessBackend() || !me.isAccountOwner) return null;

    const memberships = await userMembershipsApi.getUserMemberships();
    return memberships.length === 0 ? "finish-clinic" : null;
  },
);
