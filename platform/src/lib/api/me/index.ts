import "server-only";

import { backendFetch } from "@/lib/api/backend/fetch";
import { ONBOARDING_STEPS } from "@/lib/auth/onboarding-step";
import z from "zod";

const meSchema = z.object({
  id: z.string(),
  email: z.string(),
  givenName: z.string().nullable(),
  familyName: z.string().nullable(),
  phone: z.string().nullable(),
  treatment: z.string().nullable(),
  accountId: z.string(),
  isAccountOwner: z.boolean(),
  onboardingStep: z.enum(ONBOARDING_STEPS),
});

export type BackendMe = z.infer<typeof meSchema>;

export const meApi = {
  get: async (): Promise<BackendMe> => {
    const response = await backendFetch("/api/me", { session: true });
    return meSchema.parse(await response.json());
  },
};
