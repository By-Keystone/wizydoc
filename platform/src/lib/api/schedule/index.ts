import "server-only";

import { backendFetch } from "@/lib/api/backend/fetch";
import { pathSegment } from "@/lib/api/backend/segment";
import type { AvailabilityBlock } from "@/lib/api/availability/types";
import z from "zod";

const scheduleSchema = z.object({
  weeklySchedule: z
    .array(
      z.object({
        dayOfWeek: z.number(),
        startTime: z.string(),
        endTime: z.string(),
      }),
    )
    .nullable(),
});

const schedulePath = (clinicId: string) =>
  `/api/clinics/${pathSegment(clinicId)}/doctors/me/schedule`;

/** El horario de quien atiende en una sede, en backend-infra. */
export const scheduleApi = {
  /** `null` si todavía no lo guardó. */
  getMine: async (clinicId: string): Promise<AvailabilityBlock[] | null> => {
    const response = await backendFetch(schedulePath(clinicId), {
      session: true,
    });
    return scheduleSchema.parse(await response.json()).weeklySchedule;
  },
  /** Reemplaza el horario anterior. */
  saveMine: (clinicId: string, weeklySchedule: AvailabilityBlock[]) =>
    backendFetch(schedulePath(clinicId), {
      method: "PUT",
      body: { weeklySchedule },
      session: true,
    }),
};
