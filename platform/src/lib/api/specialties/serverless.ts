import "server-only";

import { backendFetch } from "@/lib/api/backend/fetch";
import { pathSegment } from "@/lib/api/backend/segment";
import z from "zod";

const specialtiesSchema = z.object({ specialties: z.array(z.string()) });
const mySpecialtiesSchema = z.object({
  specialties: z.array(z.string()),
  canEdit: z.boolean(),
});

const mySpecialtiesPath = (clinicId: string) =>
  `/api/clinics/${pathSegment(clinicId)}/doctors/me/specialties`;

// La lista fija de WizyDoc (backend-infra/docs/spec/doctor-specialties), con
// `BACKEND=serverless`.
export const serverlessSpecialtiesApi = {
  list: async (): Promise<string[]> => {
    const response = await backendFetch("/api/specialties", { session: true });
    return specialtiesSchema.parse(await response.json()).specialties;
  },
  /** Las del usuario en la sede donde atiende, y si las puede cambiar. */
  mine: async (
    clinicId: string,
  ): Promise<{ specialties: string[]; canEdit: boolean }> => {
    const response = await backendFetch(mySpecialtiesPath(clinicId), {
      session: true,
    });
    return mySpecialtiesSchema.parse(await response.json());
  },
  /** Las reemplaza: de 1 a 5, de la lista y sin repetir (lo revisa el backend). */
  replaceMine: (clinicId: string, specialties: string[]) =>
    backendFetch(mySpecialtiesPath(clinicId), {
      method: "PUT",
      body: { specialties },
      session: true,
    }),
};
