import "server-only";

import { backendFetch } from "@/lib/api/backend/fetch";
import { pathSegment } from "@/lib/api/backend/segment";
import type { BookingUsage } from "@/lib/api/clinic/types";
import { PLAN_VALUES } from "@/lib/plans";
import z from "zod";

const planSchema = z.enum(PLAN_VALUES);

const bookingUsageSchema = z.object({
  plan: planSchema,
  monthlyCap: z.number().int().positive().nullable(),
  month: z.string().regex(/^\d{4}-\d{2}$/),
  renewsOn: z.iso.date(),
  bookedThisMonth: z.number().int().nonnegative(),
  missedThisMonth: z.number().int().nonnegative(),
  nextPlan: z
    .object({
      plan: planSchema,
      monthlyCap: z.number().int().positive().nullable(),
    })
    .nullable(),
  patientContact: z.string().nullable(),
});

// Aparte del api de Railway: Inicio de la sede con `BACKEND=serverless`
// (docs/features/inicio-sede-uso-mes/plan.md).
export const serverlessClinicsApi = {
  /** La tarjeta de uso del mes; la ruta sólo responde a un `ADMIN` (D-2). */
  bookingUsage: async (clinicId: string): Promise<BookingUsage> => {
    const response = await backendFetch(
      `/api/clinics/${pathSegment(clinicId)}/booking-usage`,
      { session: true },
    );
    return bookingUsageSchema.parse(await response.json());
  },
};
