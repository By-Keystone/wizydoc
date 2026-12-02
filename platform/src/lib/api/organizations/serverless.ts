import "server-only";

import { backendFetch } from "@/lib/api/backend/fetch";
import type { ClinicInput } from "@/lib/onboarding/clinic";

// Aparte de `index.ts`, que llama al api de Railway: éste es el de
// backend-infra, con `BACKEND=serverless`.
export const serverlessOrganizationsApi = {
  /**
   * «Tu consultorio»: crea la organización y su sede. Un pedido idéntico
   * dentro de 24 horas no crea otra y responde lo mismo.
   */
  create: (clinic: ClinicInput) =>
    backendFetch("/api/organizations", {
      method: "POST",
      body: clinic,
      session: true,
    }),
};
