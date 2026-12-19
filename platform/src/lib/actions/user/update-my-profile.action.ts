"use server";

import { doFetchJson } from "@/lib/api/fetch";
import { tags } from "@/lib/api/user";
import { toActionState } from "@/lib/actions/to-action-state";
import type { ActionState, FieldErrors } from "@/lib/actions/types";
import { ApiError } from "@/lib/api/errors";
import { usersApi as serverlessUsersApi } from "@/lib/api/users";
import { getMe } from "@/lib/auth/me";
import { getSession } from "@/lib/auth/session";
import { isServerlessBackend } from "@/lib/backend";
import { personalDataSchema } from "@/lib/onboarding/personal-data";
import { revalidateTag } from "next/cache";
import z, { treeifyError } from "zod";

const updateMyProfileSchema = z.object({
  name: z.string().trim().min(1, { error: "Ingresa tu nombre" }),
  lastName: z.string().trim().min(1, { error: "Ingresa tu apellido" }),
  phone: z.string().trim().min(1, { error: "Ingresa tu celular" }),
  treatment: z.enum(["DR", "DRA"]).nullable().optional(),
});

export type UpdateMyProfileFields = z.infer<typeof updateMyProfileSchema> &
  Record<string, unknown>;

export async function updateMyProfileAction(
  _prevState: ActionState<UpdateMyProfileFields>,
  data: FormData,
): Promise<ActionState<UpdateMyProfileFields>> {
  if (isServerlessBackend()) return updateServerlessProfile(data);

  const session = await getSession();
  if (!session) return { status: "auth-expired" };

  const fields: Record<string, unknown> = {
    name: data.get("name"),
    lastName: data.get("lastName"),
    phone: data.get("phone"),
  };

  // El tratamiento solo viaja si el formulario lo pintó: quien no atiende en
  // ninguna sede no lo tiene y reenviarlo haría fallar todo el guardado.
  if (data.has("treatment")) {
    const treatment = data.get("treatment");
    fields.treatment = treatment === "" ? null : treatment;
  }

  const parsed = updateMyProfileSchema.safeParse(fields);

  if (!parsed.success) {
    return {
      status: "error",
      message: "Revisa los datos marcados.",
      fieldErrors: treeifyError(parsed.error).properties,
    };
  }

  try {
    await doFetchJson("/user/me/profile", {
      method: "PATCH",
      body: JSON.stringify(parsed.data),
    });

    revalidateTag(tags.myProfile());

    return { status: "success", message: "Guardamos tus datos." };
  } catch (error) {
    return toActionState(error);
  }
}

// Los campos de «Tus datos» con su nombre en `PUT /api/users/me`.
const SERVERLESS_FIELD: Record<string, keyof UpdateMyProfileFields> = {
  givenName: "name",
  familyName: "lastName",
  phone: "phone",
  treatment: "treatment",
};
const UNAUTHORIZED = 401;
const BAD_REQUEST = 400;

/**
 * Con `serverless`, «Tus datos» se guardan como en el onboarding
 * (docs/features/especialidades-serverless/plan.md, D-2), con sus reglas.
 * Sin el campo de tratamiento (quien no atiende), va sin tratamiento.
 */
async function updateServerlessProfile(
  data: FormData,
): Promise<ActionState<UpdateMyProfileFields>> {
  const parsed = personalDataSchema.safeParse({
    givenName: data.get("name"),
    familyName: data.get("lastName"),
    phone: data.get("phone"),
    // Quien no atiende no ve el campo: se conserva el que ya tiene, porque
    // `PUT /api/users/me` sin tratamiento lo borra.
    treatment: data.has("treatment")
      ? data.get("treatment")
      : ((await getMe())?.treatment ?? ""),
  });
  if (!parsed.success) {
    const fieldErrors: FieldErrors<UpdateMyProfileFields> = {};
    for (const issue of parsed.error.issues) {
      const field = SERVERLESS_FIELD[String(issue.path[0])];
      // El tratamiento no se marca en su campo: sólo falla con un formulario
      // manipulado, y su mensaje va en el aviso.
      if (field === "treatment") {
        return { status: "error", message: issue.message };
      }
      if (field && !fieldErrors[field]) {
        fieldErrors[field] = { errors: [issue.message] };
      }
    }
    return {
      status: "error",
      message: "Revisa los datos marcados.",
      fieldErrors,
    };
  }

  try {
    await serverlessUsersApi.updateMe(parsed.data);
    return { status: "success", message: "Guardamos tus datos." };
  } catch (error) {
    if (error instanceof ApiError && error.status === UNAUTHORIZED) {
      return { status: "auth-expired" };
    }
    if (
      error instanceof ApiError &&
      error.status === BAD_REQUEST &&
      error.message
    ) {
      return { status: "error", message: error.message };
    }
    return toActionState(error);
  }
}
