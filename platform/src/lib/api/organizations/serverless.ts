import "server-only";

import { backendFetch } from "@/lib/api/backend/fetch";
import { pathSegment } from "@/lib/api/backend/segment";
import type { ClinicInput } from "@/lib/onboarding/clinic";
import type { OrganizationUser } from "./types";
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

const organizationUsersSchema = z.array(
  z.object({
    name: z.string(),
    lastName: z.string(),
    email: z.string(),
    phone: z.string(),
    invitationStatus: z.literal("pending").nullable(),
    accesses: z.array(
      z.object({
        clinicId: z.string().nullable(),
        clinicName: z.string().nullable(),
        role: z.enum(["ADMIN", "DOCTOR", "USER"]),
      }),
    ),
  }),
);

const summarySchema = z.object({
  clinicCount: z.number().int().nonnegative(),
  doctorCount: z.number().int().nonnegative(),
});

export type ServerlessOrganization = z.infer<
  typeof organizationsSchema
>["organizations"][number];

// Aparte de `index.ts`, que llama al api de Railway: éste es el de
// backend-infra, con `BACKEND=serverless`.
export const serverlessOrganizationsApi = {
  /** Las personas de la organización, con sus accesos; la misma forma que Railway. */
  users: async (organizationId: string): Promise<OrganizationUser[]> => {
    const response = await backendFetch(
      `/api/organizations/${pathSegment(organizationId)}/users`,
      { session: true },
    );
    return organizationUsersSchema.parse(await response.json());
  },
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
  /**
   * Las tarjetas de Inicio de la organización: cuántas sedes y cuántos
   * médicos. Sólo para su `ADMIN`; los médicos son personas, no uno por sede.
   */
  summary: async (organizationId: string) => {
    const response = await backendFetch(
      `/api/organizations/${encodeURIComponent(organizationId)}/summary`,
      { session: true },
    );
    return summarySchema.parse(await response.json());
  },
  /** Las organizaciones de las que la persona es miembro, con sus sedes. */
  list: async (): Promise<ServerlessOrganization[]> => {
    const response = await backendFetch("/api/organizations", {
      session: true,
    });
    return organizationsSchema.parse(await response.json()).organizations;
  },
};
