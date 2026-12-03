import "server-only";

import { backendFetch } from "@/lib/api/backend/fetch";
import type { ClinicInput } from "@/lib/onboarding/clinic";
import z from "zod";

const organizationsSchema = z.object({
  organizations: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      clinics: z.array(z.object({ id: z.string(), name: z.string() })),
    }),
  ),
});

export type ServerlessOrganization = z.infer<
  typeof organizationsSchema
>["organizations"][number];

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
  /**
   * «Crear organización» de «Elige dónde entrar»: una organización vacía, con
   * quien la crea como `ADMIN`. Un nombre que ya existe en la cuenta responde
   * 409.
   */
  createEmpty: (name: string) =>
    backendFetch("/api/accounts/me/organizations", {
      method: "POST",
      body: { name },
      session: true,
    }),
  /** Las organizaciones de las que la persona es miembro, con sus sedes. */
  list: async (): Promise<ServerlessOrganization[]> => {
    const response = await backendFetch("/api/organizations", {
      session: true,
    });
    return organizationsSchema.parse(await response.json()).organizations;
  },
};
