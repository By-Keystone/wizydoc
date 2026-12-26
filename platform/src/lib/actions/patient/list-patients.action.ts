"use server";

import { toActionState } from "@/lib/actions/to-action-state";
import type { DataActionState } from "@/lib/actions/types";
import { ApiError, isPlanFeatureError } from "@/lib/api/errors";
import { patientsClient } from "@/lib/api/patients/client";
import {
  type PatientsPage,
  SEARCH_MAX_CHARACTERS,
} from "@/lib/api/patients/types";
import z from "zod";
import { patientIdSchema, patientScopeSchema } from "./request-schemas";

const UNAUTHORIZED = 401;

const listPatientsSchema = z.object({
  scope: patientScopeSchema,
  resourceId: patientIdSchema,
  search: z.string().max(SEARCH_MAX_CHARACTERS).optional(),
  from: patientIdSchema.optional(),
});

export type ListPatientsResult =
  | DataActionState<PatientsPage>
  | { status: "plan-required" };

export async function listPatientsAction(
  input: z.input<typeof listPatientsSchema>,
): Promise<ListPatientsResult> {
  const parsed = listPatientsSchema.safeParse(input);

  if (!parsed.success) {
    return { status: "error", message: "Revisa los datos de la búsqueda" };
  }

  const { scope, resourceId, search, from } = parsed.data;
  const patients = patientsClient();

  try {
    const page = search
      ? await patients.searchPatients(scope, { resourceId, search, from })
      : await patients.getPatients(scope, { resourceId, from });

    return { status: "success", data: page };
  } catch (error) {
    if (isPlanFeatureError(error)) return { status: "plan-required" };
    // Con `serverless`, una sesión vencida es un 401 del backend.
    if (error instanceof ApiError && error.status === UNAUTHORIZED) {
      return { status: "auth-expired" };
    }

    return toActionState(error);
  }
}
