import "server-only";

import { backendFetch } from "@/lib/api/backend/fetch";
import { pathSegment } from "@/lib/api/backend/segment";
import type { AppointmentStatus } from "@/lib/api/appointments/types";
import type {
  BookingUsage,
  ClinicAppointment,
  ClinicMember,
  ClinicMetrics,
} from "@/lib/api/clinic/types";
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

const appointmentStatuses = [
  "PENDING",
  "CONFIRMED",
  "CANCELLED",
  "COMPLETED",
  "NO_SHOW",
] as const satisfies readonly AppointmentStatus[];

const count = z.number().int().nonnegative();
const clinicMetricsSchema = z.object({
  appointments: count,
  doctors: count.optional(),
  memberships: count.optional(),
});

const todayAppointmentsSchema = z.object({
  appointments: z.array(
    z.object({
      id: z.string(),
      scheduledAt: z.iso.datetime(),
      time: z.string().regex(/^\d{2}:\d{2}$/),
      durationMinutes: z.number().int().positive(),
      status: z.enum(appointmentStatuses),
      specialty: z.string(),
      patient: z.object({
        name: z.string(),
        lastName: z.string(),
        phone: z.string(),
      }),
      doctor: z.object({ displayName: z.string() }),
    }),
  ),
});

const clinicUsersSchema = z.array(
  z.object({
    userId: z.string(),
    name: z.string(),
    lastName: z.string(),
    email: z.string(),
    phone: z.string(),
    role: z.enum(["ADMIN", "DOCTOR", "USER"]),
    specialties: z.array(z.string()),
  }),
);

const clinicPath = (clinicId: string, route: string) =>
  `/api/clinics/${pathSegment(clinicId)}/${route}`;

// Aparte del api de Railway: Inicio de la sede con `BACKEND=serverless`
// (docs/features/inicio-sede-uso-mes/plan.md).
export const serverlessClinicsApi = {
  /**
   * Los miembros de la sede (backend-infra/docs/spec/user-invitations), en la
   * forma de Railway: en backend-infra el médico es su usuario, y cada
   * especialidad es su nombre (D-2 de docs/features/usuarios-serverless/plan.md).
   */
  users: async (clinicId: string): Promise<ClinicMember[]> => {
    const response = await backendFetch(clinicPath(clinicId, "users"), {
      session: true,
    });
    return clinicUsersSchema
      .parse(await response.json())
      .map(({ userId, specialties, ...user }) => ({
        ...user,
        doctorProfileId: user.role === "DOCTOR" ? userId : null,
        specialties: specialties.map((name) => ({ id: name, name })),
      }));
  },
  /** La tarjeta de uso del mes; la ruta sólo responde a un `ADMIN` (D-2). */
  bookingUsage: async (clinicId: string): Promise<BookingUsage> => {
    const response = await backendFetch(clinicPath(clinicId, "booking-usage"), {
      session: true,
    });
    return bookingUsageSchema.parse(await response.json());
  },
  /**
   * Las métricas de la sede; en Gratis y Consultorio, un 402 que platform
   * muestra como la mejora de plan (docs/features/inicio-sede-citas-metricas).
   */
  metrics: async (clinicId: string): Promise<ClinicMetrics> => {
    const response = await backendFetch(clinicPath(clinicId, "metrics"), {
      session: true,
    });
    return clinicMetricsSchema.parse(await response.json());
  },
  /**
   * Guarda o quita (`null`) el número de la sede para sus pacientes; sólo
   * para su `ADMIN` (docs/features/contacto-sede-serverless).
   */
  updatePatientContact: (clinicId: string, patientContact: string | null) =>
    backendFetch(clinicPath(clinicId, "patient-contact"), {
      method: "PUT",
      body: { patientContact },
      session: true,
    }),
  /** Las citas de hoy de la sede; un `DOCTOR` recibe sólo las suyas. */
  todayAppointments: async (clinicId: string): Promise<ClinicAppointment[]> => {
    const response = await backendFetch(
      clinicPath(clinicId, "appointments/today"),
      { session: true },
    );
    return todayAppointmentsSchema.parse(await response.json()).appointments;
  },
};
