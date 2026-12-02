"use server";

import type { ActionState } from "@/lib/actions/types";
import { accountsApi } from "@/lib/api/accounts";
import { ApiError } from "@/lib/api/errors";
import { isServerlessBackend } from "@/lib/backend";
import { CHOOSE_PLAN_ERROR } from "@/lib/onboarding/messages";
import { PLAN_VALUES } from "@/lib/plans";
import { redirect } from "next/navigation";
import z from "zod";

const UNAUTHORIZED = 401;
// 400 (un plan de pago en la beta) y 403 (no es el dueño) traen un mensaje
// en español que se puede mostrar tal cual.
const STATUSES_WITH_MESSAGE = new Set([400, 403]);

const planSchema = z.enum(PLAN_VALUES, { error: "Elige un plan." });

/**
 * «Tu plan» (D-9 de docs/features/onboarding-por-pasos/plan.md). Si sale bien
 * no vuelve: redirige a `/onboarding`, que muestra el paso siguiente. El
 * backend decide si acepta el plan durante la beta.
 */
export async function choosePlanAction(
  formData: FormData,
): Promise<ActionState> {
  if (!isServerlessBackend()) {
    return { status: "error", message: CHOOSE_PLAN_ERROR };
  }

  const plan = planSchema.safeParse(formData.get("plan"));
  if (!plan.success) {
    return { status: "error", message: plan.error.issues[0].message };
  }

  try {
    await accountsApi.chooseSubscription(plan.data);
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
    console.error("[choose-plan]", {
      httpStatus: error instanceof ApiError ? error.status : undefined,
      errorName: error instanceof Error ? error.name : typeof error,
    });
    return { status: "error", message: CHOOSE_PLAN_ERROR };
  }

  redirect("/onboarding");
}
