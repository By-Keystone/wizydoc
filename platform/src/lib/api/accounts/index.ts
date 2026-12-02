import "server-only";

import { backendFetch } from "@/lib/api/backend/fetch";
import type { Plan } from "@/lib/plans";

export const accountsApi = {
  /** «Tu plan» en el onboarding: responde 200 también si ya lo tenía. */
  chooseSubscription: (plan: Plan) =>
    backendFetch("/api/accounts/me/subscription", {
      method: "PUT",
      body: { plan },
      session: true,
    }),
};
