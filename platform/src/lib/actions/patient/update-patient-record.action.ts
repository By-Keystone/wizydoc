"use server";

import { tags } from "@/lib/api/patients";
import { patientsClient } from "@/lib/api/patients/client";
import type {
  PatientRecordChange,
  PatientScope,
} from "@/lib/api/patients/types";
import { toActionState } from "@/lib/actions/to-action-state";
import type { ActionState } from "@/lib/actions/types";
import { getSession } from "@/lib/auth/session";
import { isServerlessBackend } from "@/lib/backend";
import { ApiError } from "@/lib/api/errors";
import { revalidateTag } from "next/cache";
import z, { treeifyError } from "zod";
import { patientIdSchema, patientScopeSchema } from "./request-schemas";

const UNAUTHORIZED = 401;

const optionalText = z.string().nullable();

const updatePatientRecordSchema = z.object({
  name: z.string().trim().min(1, "El nombre es requerido"),
  lastName: z.string().trim().min(1, "El apellido es requerido"),
  phone: z.string().trim().min(1, "El teléfono es requerido"),
  email: z.email("El email no es válido"),
  birthDate: z.iso.date("La fecha de nacimiento no es válida").nullable(),
  sex: optionalText,
  emergencyContact: optionalText,
  insurer: optionalText,
  bloodType: optionalText.optional(),
  allergies: z.array(z.string().trim().min(1)).optional(),
  background: optionalText.optional(),
  medications: optionalText.optional(),
  allergiesReviewed: z.boolean().optional(),
});

export type UpdatePatientRecordFields = z.infer<
  typeof updatePatientRecordSchema
> &
  Record<string, unknown>;

/** Un input vacío es "sin dato", no la cadena vacía. */
const orNull = (value: FormDataEntryValue | null) => {
  const text = typeof value === "string" ? value.trim() : "";

  return text === "" ? null : text;
};

export async function updatePatientRecordAction(
  scope: PatientScope,
  resourceId: string,
  patientId: string,
  _prevState: ActionState<UpdatePatientRecordFields>,
  data: FormData,
): Promise<ActionState<UpdatePatientRecordFields>> {
  // Con `serverless` la sesión la comprueba el backend: sin ella, 401.
  if (!isServerlessBackend() && !(await getSession())) {
    return { status: "auth-expired" };
  }

  // El alcance y los ids llegan del navegador, como argumentos de la action.
  const target = z
    .object({
      scope: patientScopeSchema,
      resourceId: patientIdSchema,
      patientId: patientIdSchema,
    })
    .safeParse({ scope, resourceId, patientId });
  if (!target.success) {
    return { status: "error", message: "Revisa los datos del formulario" };
  }

  const fields: Record<string, unknown> = {
    name: data.get("name"),
    lastName: data.get("lastName"),
    phone: data.get("phone"),
    email: data.get("email"),
    birthDate: orNull(data.get("birthDate")),
    sex: orNull(data.get("sex")),
    emergencyContact: orNull(data.get("emergencyContact")),
    insurer: orNull(data.get("insurer")),
  };

  // Los datos de salud solo viajan si el formulario los pintó. Quien no puede
  // editarlos no los envía, y así corregir un teléfono no se lleva un 403.
  if (data.has("healthEditable")) {
    fields.bloodType = orNull(data.get("bloodType"));
    fields.allergies = data.getAll("allergies").map(String);
    fields.background = orNull(data.get("background"));
    fields.medications = orNull(data.get("medications"));
    fields.allergiesReviewed = data.get("allergiesReviewed") === "on";
  }

  const parsed = updatePatientRecordSchema.safeParse(fields);

  if (!parsed.success) {
    return {
      status: "error",
      message: "Revisa los datos del formulario",
      fieldErrors: treeifyError(parsed.error).properties,
    };
  }

  try {
    const change: PatientRecordChange = parsed.data;
    await patientsClient().updatePatient(
      target.data.scope,
      target.data.resourceId,
      target.data.patientId,
      change,
    );

    // Sólo Railway cachea la ficha; con `serverless` no hay etiqueta (D-6 de
    // docs/features/pacientes-serverless/plan.md).
    if (!isServerlessBackend()) revalidateTag(tags.patient(patientId));

    return { status: "success", message: "Ficha actualizada" };
  } catch (error) {
    if (error instanceof ApiError && error.status === UNAUTHORIZED) {
      return { status: "auth-expired" };
    }
    return toActionState(error);
  }
}
