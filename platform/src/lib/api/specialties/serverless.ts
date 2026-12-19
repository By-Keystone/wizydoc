import "server-only";

import { backendFetch } from "@/lib/api/backend/fetch";
import z from "zod";

const specialtiesSchema = z.object({ specialties: z.array(z.string()) });

// La lista fija de WizyDoc (backend-infra/docs/spec/doctor-specialties), con
// `BACKEND=serverless`.
export const serverlessSpecialtiesApi = {
  list: async (): Promise<string[]> => {
    const response = await backendFetch("/api/specialties", { session: true });
    return specialtiesSchema.parse(await response.json()).specialties;
  },
};
