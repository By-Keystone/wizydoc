"use server";

import { tags } from "@/lib/api/clinic";
import { serverlessClinicsApi } from "@/lib/api/clinics/serverless";
import { ApiError } from "@/lib/api/errors";
import { doFetchJson } from "@/lib/api/fetch";
import { toActionState } from "@/lib/actions/to-action-state";
import type { ActionState } from "@/lib/actions/types";
import { segmentId } from "@/lib/auth/load-workspace";
import { getSession } from "@/lib/auth/session";
import { isServerlessBackend } from "@/lib/backend";
import { revalidatePath, revalidateTag } from "next/cache";
import z, { treeifyError } from "zod";

const updatePatientContactSchema = z.object({
  patientContact: z.string().trim(),
});

export type UpdatePatientContactFields = z.infer<
  typeof updatePatientContactSchema
> &
  Record<string, unknown>;

const HTTP_BAD_REQUEST = 400;
const HTTP_UNAUTHORIZED = 401;
const HTTP_FORBIDDEN = 403;

// Con `serverless`, backend-infra (docs/features/contacto-sede-serverless,
// D-1). La tarjeta de uso no usa el caché de Next: se vuelve a pintar Inicio
// en lugar de invalidar el tag (D-2).
async function savePatientContact(
  clinicId: string,
  patientContact: string | null,
) {
  if (!isServerlessBackend()) {
    await doFetchJson(`/clinic/${clinicId}/patient-contact`, {
      method: "PUT",
      body: JSON.stringify({ patientContact }),
    });
    revalidateTag(tags.bookingUsage(clinicId));
    return;
  }
  await serverlessClinicsApi.updatePatientContact(
    segmentId(clinicId),
    patientContact,
  );
  revalidatePath("/account/[accountId]/clinic/[clinicId]/dashboard", "page");
}

export async function updatePatientContactAction(
  clinicId: string,
  _prevState: ActionState<UpdatePatientContactFields>,
  data: FormData,
): Promise<ActionState<UpdatePatientContactFields>> {
  // Con `serverless` la sesión la exige backend-infra: su 401 se traduce
  // abajo.
  if (!isServerlessBackend() && !(await getSession())) {
    return { status: "auth-expired" };
  }

  const parsed = updatePatientContactSchema.safeParse({
    patientContact: data.get("patientContact") ?? "",
  });

  if (!parsed.success) {
    return {
      status: "error",
      message: "Revisa el número.",
      fieldErrors: treeifyError(parsed.error).properties,
    };
  }

  const patientContact = parsed.data.patientContact || null;

  try {
    await savePatientContact(clinicId, patientContact);

    return {
      status: "success",
      message: patientContact
        ? "Guardamos el número para tus pacientes."
        : "Quitamos el número.",
    };
  } catch (error) {
    if (error instanceof ApiError && error.status === HTTP_UNAUTHORIZED) {
      return { status: "auth-expired" };
    }
    if (error instanceof ApiError && error.status === HTTP_FORBIDDEN) {
      return {
        status: "error",
        message: "Solo un administrador puede cambiar este número.",
      };
    }
    if (error instanceof ApiError && error.status === HTTP_BAD_REQUEST) {
      return {
        status: "error",
        message: error.message,
        fieldErrors: { patientContact: { errors: [error.message] } },
      };
    }
    return toActionState(error);
  }
}
