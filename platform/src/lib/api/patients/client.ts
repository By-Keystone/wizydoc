import "server-only";

import { isServerlessBackend } from "@/lib/backend";
import { patientsApi } from ".";
import { serverlessPatientsApi } from "./serverless";
import type { PatientScope } from "./types";

/**
 * Los pacientes de backend-infra con `BACKEND=serverless`, el api de Railway
 * si no. Railway deduce del id si es una sede o una organización, así que
 * ignora el `scope` (docs/features/pacientes-serverless/plan.md, D-3).
 */
export const patientsClient = (): typeof serverlessPatientsApi =>
  isServerlessBackend()
    ? serverlessPatientsApi
    : {
        getPatients: (_scope: PatientScope, request) =>
          patientsApi.getPatients(request),
        searchPatients: (_scope: PatientScope, request) =>
          patientsApi.searchPatients(request),
        getPatientDetail: (_scope: PatientScope, resourceId, patientId) =>
          patientsApi.getPatientDetail(resourceId, patientId),
        updatePatient: (_scope: PatientScope, resourceId, patientId, change) =>
          patientsApi.updatePatient(resourceId, patientId, change),
      };
