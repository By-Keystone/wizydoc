import "server-only";

import { isServerlessBackend } from "@/lib/backend";
import { appointmentsApi } from ".";
import { serverlessAppointmentsApi } from "./serverless";

/**
 * El cliente del link de autogestión: backend-infra con `BACKEND=serverless`,
 * el api de Railway si no. Los dos tienen la misma forma.
 */
export const manageApi = () =>
  isServerlessBackend() ? serverlessAppointmentsApi : appointmentsApi;
