"use server";

import type { ActionState } from "@/lib/actions/types";
import { ApiError } from "@/lib/api/errors";
import { usersApi } from "@/lib/api/users";
import { isServerlessBackend } from "@/lib/backend";
import { SAVE_PERSONAL_DATA_ERROR } from "@/lib/onboarding/messages";
import {
  type PersonalDataFields,
  personalDataSchema,
} from "@/lib/onboarding/personal-data";
import { redirect } from "next/navigation";
import { treeifyError } from "zod";

const BAD_REQUEST = 400;
const UNAUTHORIZED = 401;

/**
 * «Tus datos» (D-5 de docs/features/onboarding-por-pasos/plan.md). Si sale
 * bien no vuelve: redirige a `/onboarding`, que muestra el paso que calcula el
 * backend.
 */
export async function savePersonalDataAction(
  formData: FormData,
): Promise<ActionState<PersonalDataFields>> {
  if (!isServerlessBackend()) {
    return { status: "error", message: SAVE_PERSONAL_DATA_ERROR };
  }

  const parsed = personalDataSchema.safeParse({
    treatment: formData.get("treatment") ?? "",
    givenName: formData.get("givenName"),
    familyName: formData.get("familyName"),
    phone: formData.get("phone"),
  });
  if (!parsed.success) {
    return {
      status: "error",
      message: parsed.error.issues[0].message,
      fieldErrors: treeifyError(parsed.error).properties,
    };
  }

  try {
    await usersApi.updateMe(parsed.data);
  } catch (error) {
    if (error instanceof ApiError && error.status === UNAUTHORIZED) {
      redirect("/login");
    }
    if (error instanceof ApiError && error.status === BAD_REQUEST) {
      return {
        status: "error",
        message: error.message || SAVE_PERSONAL_DATA_ERROR,
      };
    }
    console.error("[save-personal-data]", {
      httpStatus: error instanceof ApiError ? error.status : undefined,
      errorName: error instanceof Error ? error.name : typeof error,
    });
    return { status: "error", message: SAVE_PERSONAL_DATA_ERROR };
  }

  redirect("/onboarding");
}
