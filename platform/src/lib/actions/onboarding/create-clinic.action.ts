"use server";

import type { ActionState } from "@/lib/actions/types";
import { ApiError } from "@/lib/api/errors";
import { serverlessOrganizationsApi } from "@/lib/api/organizations/serverless";
import { isServerlessBackend } from "@/lib/backend";
import { type ClinicFields, clinicSchema } from "@/lib/onboarding/clinic";
import { CREATE_CLINIC_ERROR } from "@/lib/onboarding/messages";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { treeifyError } from "zod";

const UNAUTHORIZED = 401;
// 400 (entrada inválida), 403 (no es el dueño) y 409 (el mismo pedido sigue
// en curso) traen un mensaje en español que se puede mostrar tal cual.
const STATUSES_WITH_MESSAGE = new Set([400, 403, 409]);

/**
 * «Tu consultorio» (D-16 de docs/features/onboarding-por-pasos/plan.md). A
 * diferencia de los otros pasos, si sale bien responde `success` en vez de
 * redirigir: el formulario tiene que saber que se creó para borrar su
 * borrador, y un `redirect` no se distingue del de `/login` por sesión vencida.
 */
export async function createClinicAction(
  formData: FormData,
): Promise<ActionState<ClinicFields>> {
  if (!isServerlessBackend()) {
    return { status: "error", message: CREATE_CLINIC_ERROR };
  }

  const parsed = clinicSchema.safeParse({
    name: formData.get("name"),
    address: formData.get("address"),
    specialty: formData.get("specialty"),
  });
  if (!parsed.success) {
    return {
      status: "error",
      message: parsed.error.issues[0].message,
      fieldErrors: treeifyError(parsed.error).properties,
    };
  }

  try {
    await serverlessOrganizationsApi.create(parsed.data);
  } catch (error) {
    if (error instanceof ApiError && error.status === UNAUTHORIZED) {
      redirect("/login");
    }
    if (
      error instanceof ApiError &&
      STATUSES_WITH_MESSAGE.has(error.status) &&
      error.message
    ) {
      return { status: "error", message: error.message };
    }
    console.error("[create-clinic]", {
      httpStatus: error instanceof ApiError ? error.status : undefined,
      errorName: error instanceof Error ? error.name : typeof error,
    });
    return { status: "error", message: CREATE_CLINIC_ERROR };
  }

  revalidatePath("/onboarding");
  return { status: "success" };
}
