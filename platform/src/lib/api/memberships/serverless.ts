import "server-only";

import { backendFetch } from "@/lib/api/backend/fetch";
import { MembershipRole } from "@/lib/utils";
import z from "zod";
import type { Membership } from "./index";

const roleSchema = z.enum(MembershipRole);

const membershipsSchema = z.object({
  organizations: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      role: roleSchema.nullable(),
      clinics: z.array(
        z.object({
          id: z.string(),
          name: z.string(),
          role: roleSchema,
          accessVia: z.enum(["INHERITED_FROM_ORG", "DIRECT"]),
        }),
      ),
    }),
  ),
});

// Aparte de `index.ts`, que llama al api de Railway: éste es el de
// backend-infra, con `BACKEND=serverless`.
export const serverlessMembershipsApi = {
  /**
   * Dónde puede entrar la persona, traducido al `Membership` que ya usa
   * «Elige dónde entrar» para no tocar la pantalla (D-1 de
   * docs/features/seleccion-recursos/plan.md). La respuesta no trae la cuenta:
   * es la de la sesión.
   */
  list: async (accountId: string | null): Promise<Membership[]> => {
    const response = await backendFetch("/api/users/me/memberships", {
      session: true,
    });
    const { organizations } = membershipsSchema.parse(await response.json());

    return organizations.map((organization) => ({
      organization: { resourceId: organization.id, name: organization.name },
      membership: organization.role ? { role: organization.role } : null,
      accountId,
      clinics: organization.clinics.map((clinic) => ({
        resourceId: clinic.id,
        name: clinic.name,
        role: clinic.role,
        accessVia: clinic.accessVia,
      })),
    }));
  },
};
