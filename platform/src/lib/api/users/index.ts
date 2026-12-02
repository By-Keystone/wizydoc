import "server-only";

import { backendFetch } from "@/lib/api/backend/fetch";
import type { PersonalDataInput } from "@/lib/onboarding/personal-data";

export const usersApi = {
  /** «Tus datos» en el onboarding; responde 200 con lo guardado. */
  updateMe: (personalData: PersonalDataInput) =>
    backendFetch("/api/users/me", {
      method: "PUT",
      body: personalData,
      session: true,
    }),
  /**
   * Termina el onboarding; repetirlo no cambia nada. Responde 409 con el
   * paso que falta si falta uno obligatorio.
   */
  completeOnboarding: () =>
    backendFetch("/api/users/me/onboarding/complete", {
      method: "POST",
      session: true,
    }),
};
