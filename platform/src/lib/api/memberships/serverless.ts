import "server-only";

import { cache } from "react";

import { backendFetch } from "@/lib/api/backend/fetch";
import { MembershipRole } from "@/lib/utils";
import z from "zod";
import type { Membership } from "./index";
import type { UserMembership } from "./types";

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
          attends: z.boolean(),
        }),
      ),
    }),
  ),
});

// `cache`: el layout del panel (el guard) y la página leen la misma lista en
// un render; así sale un solo pedido (D-1 de
// docs/features/inicio-organizacion/plan.md).
const fetchOrganizations = cache(async () => {
  const response = await backendFetch("/api/users/me/memberships", {
    session: true,
  });
  return membershipsSchema.parse(await response.json()).organizations;
});

export interface AttendedClinic {
  clinicId: string;
  clinicName: string;
  organizationId: string;
  organizationName: string;
}

// Aparte de `index.ts`, que llama al api de Railway: éste es el de
// backend-infra, con `BACKEND=serverless`.

export const serverlessMembershipsApi = {
  /**
   * Las sedes donde la persona atiende y las organizaciones que administra,
   * para «Mi perfil» (docs/features/especialidades-serverless/plan.md, D-3).
   */
  forProfile: async (): Promise<{
    attendedClinics: AttendedClinic[];
    adminOrganizations: { organizationId: string; organizationName: string }[];
  }> => {
    const organizations = await fetchOrganizations();
    return {
      attendedClinics: organizations.flatMap((organization) =>
        organization.clinics
          .filter((clinic) => clinic.attends)
          .map((clinic) => ({
            clinicId: clinic.id,
            clinicName: clinic.name,
            organizationId: organization.id,
            organizationName: organization.name,
          })),
      ),
      adminOrganizations: organizations
        .filter((organization) => organization.role === MembershipRole.ADMIN)
        .map((organization) => ({
          organizationId: organization.id,
          organizationName: organization.name,
        })),
    };
  },
  /**
   * Dónde puede entrar la persona, traducido al `Membership` que ya usa
   * «Elige dónde entrar» para no tocar la pantalla (D-1 de
   * docs/features/seleccion-recursos/plan.md). La respuesta no trae la cuenta:
   * es la de la sesión.
   */
  list: async (accountId: string | null): Promise<Membership[]> => {
    const organizations = await fetchOrganizations();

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
  /**
   * La membership de un recurso, como el `UserMembership` que usa el panel, y
   * si la persona atiende ahí; `null` si no es miembro (D-1 y D-2 de
   * docs/features/panel-guard/plan.md). Una organización sin rol no cuenta:
   * la persona sólo es miembro de alguna de sus sedes. `doctorProfileId` sale
   * en `null`: lo completa quien tiene el usuario, para no esperar a `getMe()`.
   */
  forResource: async (
    resourceId: string,
  ): Promise<{ membership: UserMembership; attends: boolean } | null> => {
    const organizations = await fetchOrganizations();

    for (const organization of organizations) {
      if (organization.id === resourceId) {
        return organization.role
          ? {
              membership: {
                resourceId: organization.id,
                resourceName: organization.name,
                resourceType: "ORGANIZATION",
                role: organization.role,
              },
              attends: false,
            }
          : null;
      }
      const clinic = organization.clinics.find(({ id }) => id === resourceId);
      if (clinic) {
        return {
          membership: {
            membershipId: null,
            resourceId: clinic.id,
            resourceName: clinic.name,
            resourceType: "CLINIC",
            parentOrganization: {
              resourceId: organization.id,
              name: organization.name,
            },
            role: clinic.role,
            accessVia: clinic.accessVia,
            doctorProfileId: null,
          },
          attends: clinic.attends,
        };
      }
    }
    return null;
  },
};
