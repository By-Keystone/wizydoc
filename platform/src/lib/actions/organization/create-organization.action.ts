"use server";

import { doFetchJson } from "@/lib/api/fetch";
import { toActionState } from "@/lib/actions/to-action-state";
import { ApiError } from "@/lib/api/errors";
import { tags } from "@/lib/api/memberships";
import { serverlessOrganizationsApi } from "@/lib/api/organizations/serverless";
import { getSession } from "@/lib/auth/session";
import { isServerlessBackend } from "@/lib/backend";
import { revalidatePath, revalidateTag } from "next/cache";
import z, { treeifyError } from "zod";

const createOrganizationSchema = z.object({
  name: z.string(),
});

export type CreateOrganizationState =
  | { status: "idle" }
  | {
      status: "error";
      message: string;
      fieldErrors?: Partial<
        Record<
          keyof z.infer<typeof createOrganizationSchema>,
          { errors: string[] } | undefined
        >
      >;
    }
  | { status: "success" }
  | { status: "auth-expired" };

// Las reglas de `POST /api/accounts/me/organizations`, con sus mensajes
// (backend-infra/docs/spec/workspace-selection/spec.md).
const serverlessOrganizationSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, { error: "Escribe el nombre de la organización." })
    .max(100, {
      error:
        "El nombre de la organización no puede tener más de 100 caracteres.",
    }),
});

const UNAUTHORIZED = 401;
// 400 (nombre inválido) y 409 (nombre repetido) son del campo; 403 (no es
// administrador) es del modal.
const NAME_ERROR_STATUSES = new Set([400, 409]);
const FORBIDDEN = 403;
const ONLY_ADMINS_MESSAGE = "Sólo un administrador puede crear organizaciones.";
const CREATE_ORGANIZATION_ERROR =
  "No pudimos crear la organización. Intenta de nuevo.";

/** D-3 de docs/features/seleccion-recursos/plan.md. */
async function createServerlessOrganization(
  data: FormData,
): Promise<CreateOrganizationState> {
  const parsed = serverlessOrganizationSchema.safeParse({
    name: data.get("name") ?? "",
  });
  if (!parsed.success) {
    return {
      status: "error",
      message: parsed.error.issues[0].message,
      fieldErrors: treeifyError(parsed.error).properties,
    };
  }

  try {
    await serverlessOrganizationsApi.createEmpty(parsed.data.name);
  } catch (error) {
    if (!(error instanceof ApiError)) {
      console.error("[create-organization]", {
        errorName: error instanceof Error ? error.name : typeof error,
      });
      return { status: "error", message: CREATE_ORGANIZATION_ERROR };
    }
    if (error.status === UNAUTHORIZED) return { status: "auth-expired" };
    if (NAME_ERROR_STATUSES.has(error.status) && error.message) {
      return {
        status: "error",
        message: error.message,
        fieldErrors: { name: { errors: [error.message] } },
      };
    }
    // El gateway también responde 403, en inglés, si la clave de API no sirve:
    // sólo se muestra el mensaje de la policy.
    if (error.status === FORBIDDEN && error.message === ONLY_ADMINS_MESSAGE) {
      return { status: "error", message: error.message };
    }
    console.error("[create-organization]", { httpStatus: error.status });
    return { status: "error", message: CREATE_ORGANIZATION_ERROR };
  }

  // Toda la cuenta: «Elige dónde entrar» vive en un grupo de rutas y la lista
  // no se cachea, así que basta con que el router vuelva a pedir la página.
  revalidatePath("/account/[accountId]", "layout");
  return { status: "success" };
}

export const createOrganizationAction = async (
  _prevState: CreateOrganizationState,
  data: FormData,
): Promise<CreateOrganizationState> => {
  if (isServerlessBackend()) return createServerlessOrganization(data);

  const session = await getSession();

  if (!session) return { status: "auth-expired" };

  const parsed = createOrganizationSchema.safeParse({
    name: data.get("name"),
  });

  if (!parsed.success) {
    return {
      status: "error",
      message: "Datos inválidos",
      fieldErrors: treeifyError(parsed.error).properties,
    };
  }

  try {
    await doFetchJson("/organization", {
      method: "POST",
      body: JSON.stringify(parsed.data),
    });

    revalidateTag(tags.memberships());
    return { status: "success" };
  } catch (error) {
    return toActionState(error);
  }
};
