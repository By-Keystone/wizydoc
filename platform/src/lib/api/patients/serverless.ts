import "server-only";

import { backendFetch } from "@/lib/api/backend/fetch";
import { pathSegment } from "@/lib/api/backend/segment";
import { segmentId } from "@/lib/auth/load-workspace";
import z from "zod";
import type {
  PatientDetail,
  PatientRecordChange,
  PatientScope,
  PatientsPage,
} from "./types";

const isoOrNull = z.iso.datetime().nullable();
const count = z.number().int().nonnegative();

const patientSchema = z.object({
  id: z.string(),
  name: z.string(),
  lastName: z.string(),
  email: z.string(),
  phone: z.string(),
  documentType: z.string(),
  documentNumber: z.string(),
  birthDate: z.string().nullable(),
});

const metricsSchema = z.object({
  totalAppointments: count,
  completedCount: count,
  noShowCount: count,
  firstVisitAt: isoOrNull,
  lastVisitAt: isoOrNull,
  nextAppointmentAt: isoOrNull,
});

const pageSchema = z.object({
  data: z.array(patientSchema.extend(metricsSchema.shape)),
  hasMore: z.boolean(),
  nextFrom: z.string().nullable(),
});

const detailSchema = z.object({
  data: z.object({
    patient: patientSchema.extend({
      sex: z.string().nullable(),
      emergencyContact: z.string().nullable(),
      insurer: z.string().nullable(),
      bloodType: z.string().nullable(),
      allergies: z.array(z.string()),
      background: z.string().nullable(),
      medications: z.string().nullable(),
      allergiesReviewedAt: isoOrNull,
      updatedAt: z.iso.datetime(),
      updatedBy: z.string().nullable(),
    }),
    history: z.array(
      z.object({
        id: z.string(),
        scheduledAt: z.iso.datetime(),
        status: z.enum([
          "PENDING",
          "CONFIRMED",
          "CANCELLED",
          "COMPLETED",
          "NO_SHOW",
        ]),
        specialty: z.string(),
        durationMinutes: z.number().int().positive(),
        clinicName: z.string(),
        doctorName: z.string(),
      }),
    ),
    metrics: metricsSchema,
  }),
});

const SCOPE_PATHS: Record<PatientScope, string> = {
  CLINIC: "clinics",
  ORGANIZATION: "organizations",
};

// Los ids llegan como segmentos de la URL de la página, sin decodificar
// (`%40` por `@`): se decodifican y se vuelven a codificar al armar la ruta.
const idSegment = (id: string) => pathSegment(segmentId(id));

const patientsPath = (scope: PatientScope, resourceId: string) =>
  `/api/${SCOPE_PATHS[scope]}/${idSegment(resourceId)}/patients`;

const toPage = (payload: unknown): PatientsPage => {
  const { data, hasMore, nextFrom } = pageSchema.parse(payload);
  return { patients: data, hasMore, nextFrom };
};

// Aparte del api de Railway: los pacientes con `BACKEND=serverless`
// (docs/features/pacientes-serverless/plan.md). Rutas privadas, con la sesión.
export const serverlessPatientsApi = {
  getPatients: async (
    scope: PatientScope,
    { resourceId, from }: { resourceId: string; from?: string },
  ): Promise<PatientsPage> => {
    const query = from ? `?${new URLSearchParams({ from })}` : "";
    const response = await backendFetch(
      `${patientsPath(scope, resourceId)}${query}`,
      { session: true },
    );
    return toPage(await response.json());
  },

  // El término viaja en el cuerpo y no en la URL, para que no quede en ningún
  // log de acceso.
  searchPatients: async (
    scope: PatientScope,
    {
      resourceId,
      search,
      from,
    }: { resourceId: string; search: string; from?: string },
  ): Promise<PatientsPage> => {
    const response = await backendFetch(
      `${patientsPath(scope, resourceId)}/search`,
      { method: "POST", session: true, body: { search, from } },
    );
    return toPage(await response.json());
  },

  getPatientDetail: async (
    scope: PatientScope,
    resourceId: string,
    patientId: string,
  ): Promise<PatientDetail> => {
    const response = await backendFetch(
      `${patientsPath(scope, resourceId)}/${idSegment(patientId)}`,
      { session: true },
    );
    return detailSchema.parse(await response.json()).data;
  },

  updatePatient: async (
    scope: PatientScope,
    resourceId: string,
    patientId: string,
    change: PatientRecordChange,
  ): Promise<void> => {
    await backendFetch(
      `${patientsPath(scope, resourceId)}/${idSegment(patientId)}`,
      { method: "PATCH", session: true, body: change },
    );
  },
};
