import "server-only";

import { backendFetch } from "@/lib/api/backend/fetch";
import { rateLimitedIp } from "@/lib/api/backend/patient-ip";
import type { DoctorSlots } from "@/lib/api/doctor-profile/types";
import { ApiError } from "@/lib/api/errors";
import { headers } from "next/headers";
import z from "zod";
import type {
  AppointmentPortal,
  CancellationReason,
  RescheduleAvailability,
} from "./types";

const NOT_FOUND = 404;

const viewSchema = z.object({
  status: z.enum(["PENDING", "CONFIRMED", "CANCELLED", "COMPLETED", "NO_SHOW"]),
  clinicId: z.string(),
  specialty: z.string(),
  doctorName: z.string(),
  clinicName: z.string(),
  clinicAddress: z.string(),
  date: z.string(),
  time: z.string(),
  durationMinutes: z.number().int().positive(),
  canCancel: z.boolean(),
  rescheduleBlockedBy: z.enum(["DEADLINE", "LIMIT"]).nullable(),
});

const slotsSchema = z.object({
  durationMinutes: z.number().int().positive(),
  days: z.record(z.string(), z.array(z.string())),
});

const availabilitySchema = z.object({ hasSlots: z.boolean() });

// La vista no trae el nombre del paciente: la página saluda sin él.
const toPortal = (payload: unknown): AppointmentPortal => ({
  ...viewSchema.parse(payload),
  patientName: null,
});

// Todas son `POST` con el token en el cuerpo: en la ruta quedaría en los logs
// de acceso del gateway. La IP, como la cuenta el límite de WAF de estas
// rutas: una IPv6, en su red /64.
const post = async (path: string, body: object) => {
  const ip = rateLimitedIp((await headers()).get("x-real-ip") ?? "");
  const response = await backendFetch(`/api/booking/manage${path}`, {
    method: "POST",
    body,
    ...(ip && { headers: { "x-real-ip": ip } }),
  });
  return response.json();
};

// Aparte del api de Railway: el link de autogestión con `BACKEND=serverless`
// (docs/features/autogestion-serverless/plan.md). Rutas públicas: sin sesión,
// con la clave de API del servidor de platform y la IP del navegador.
export const serverlessAppointmentsApi = {
  getPortal: async (token: string): Promise<AppointmentPortal | null> => {
    try {
      return toPortal(await post("", { token }));
    } catch (error) {
      if (error instanceof ApiError && error.status === NOT_FOUND) return null;
      throw error;
    }
  },

  cancel: async (
    token: string,
    expectedScheduledAt: string,
    reason: CancellationReason,
  ): Promise<AppointmentPortal> =>
    toPortal(await post("/cancel", { token, expectedScheduledAt, reason })),

  reschedule: async (
    token: string,
    scheduledAt: string,
    expectedScheduledAt: string,
  ): Promise<AppointmentPortal> =>
    toPortal(
      await post("/reschedule", { token, scheduledAt, expectedScheduledAt }),
    ),

  getRescheduleSlots: async (
    token: string,
    from: string,
    to: string,
  ): Promise<DoctorSlots> =>
    slotsSchema.parse(await post("/slots", { token, from, to })),

  hasRescheduleSlots: async (token: string): Promise<RescheduleAvailability> =>
    availabilitySchema.parse(await post("/has-slots", { token })),
};
