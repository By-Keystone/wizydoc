"use server";

import { toActionState } from "@/lib/actions/to-action-state";
import type { ActionState } from "@/lib/actions/types";
import { tags as clinicTags } from "@/lib/api/clinic";
import { doFetchJson } from "@/lib/api/fetch";
import { tags } from "@/lib/api/user";
import { ApiError } from "@/lib/api/errors";
import { serverlessSpecialtiesApi } from "@/lib/api/specialties/serverless";
import { getSession } from "@/lib/auth/session";
import { isServerlessBackend } from "@/lib/backend";
import { revalidateTag } from "next/cache";
import z from "zod";

const updateMySpecialtiesSchema = z.object({
  specialtyIds: z.array(z.uuid()).max(50),
});

export async function updateMySpecialtiesAction(
  organizationId: string,
  clinicId: string,
  doctorProfileId: string,
  _prevState: ActionState,
  data: FormData,
): Promise<ActionState> {
  if (isServerlessBackend())
    return replaceServerlessSpecialties(clinicId, data);

  const session = await getSession();
  if (!session) return { status: "auth-expired" };

  const parsed = updateMySpecialtiesSchema.safeParse({
    specialtyIds: data.getAll("specialtyIds"),
  });

  if (!parsed.success) {
    return { status: "error", message: "Revisa las especialidades elegidas." };
  }

  try {
    await doFetchJson(
      `/organization/${encodeURIComponent(organizationId)}/clinics/${encodeURIComponent(clinicId)}/doctors/${encodeURIComponent(doctorProfileId)}/specialties`,
      { method: "PUT", body: JSON.stringify(parsed.data) },
    );

    revalidateTag(tags.myProfile());
    revalidateTag(clinicTags.clinicUsers(clinicId));

    return { status: "success", message: "Guardamos tus especialidades." };
  } catch (error) {
    return toActionState(error);
  }
}

// 400 (de 1 a 5, de la lista), 403 (no puede cambiarlas) y 404 traen un
// mensaje en español que se muestra tal cual.
const STATUSES_WITH_MESSAGE = new Set([400, 403, 404]);
const UNAUTHORIZED = 401;
// Ya no puede cambiarlas, o la sede ya no existe: el editor se cierra.
const NO_LONGER_EDITABLE = new Set([403, 404]);
const NO_LONGER_EDITABLE_MESSAGE =
  "Ya no puedes cambiar tus especialidades en esta sede.";

/**
 * Con `serverless`, las especialidades son nombres de la lista fija, no ids
 * del catálogo (docs/features/especialidades-serverless/plan.md, D-3). La
 * organización y el médico salen de la sesión en el backend.
 */
async function replaceServerlessSpecialties(
  clinicId: string,
  data: FormData,
): Promise<ActionState> {
  const names = z
    .array(z.string())
    .max(50)
    .safeParse(data.getAll("specialtyIds"));
  if (!names.success) {
    return { status: "error", message: "Revisa las especialidades elegidas." };
  }

  try {
    // El id sale de las memberships, sin codificar.
    await serverlessSpecialtiesApi.replaceMine(clinicId, names.data);
    return { status: "success", message: "Guardamos tus especialidades." };
  } catch (error) {
    if (error instanceof ApiError && error.status === UNAUTHORIZED) {
      return { status: "auth-expired" };
    }
    if (error instanceof ApiError && NO_LONGER_EDITABLE.has(error.status)) {
      return {
        status: "error",
        message: error.message || NO_LONGER_EDITABLE_MESSAGE,
        code: "FORBIDDEN",
      };
    }
    if (
      error instanceof ApiError &&
      STATUSES_WITH_MESSAGE.has(error.status) &&
      error.message
    ) {
      return { status: "error", message: error.message };
    }
    return toActionState(error);
  }
}
