"use client";

import { Button } from "@/components/ui/button";
import { choosePlanAction } from "@/lib/actions/onboarding/choose-plan.action";
import { CHOOSE_PLAN_ERROR } from "@/lib/onboarding/messages";
import { PLAN_OPTIONS, type Plan } from "@/lib/plans";
import { cn } from "@/lib/utils";
import { Loader2 } from "lucide-react";
import Link from "next/link";
import { unstable_rethrow } from "next/navigation";
import { type FormEvent, useState, useTransition } from "react";

// Cobro con Culqi congelado en la beta (docs/PRODUCT.md, «Estado»): sólo Gratis
// se puede elegir, y el backend rechaza cualquier otro.
const BETA_PLAN: Plan = "FREE";

/**
 * Paso 2 del onboarding (D-8 a D-10 de docs/features/onboarding-por-pasos/plan.md).
 * Los planes de pago se ven deshabilitados, no ocultos: así el médico sabe qué
 * hay después.
 */
export function PlanStep() {
  const [submitError, setSubmitError] = useState<string>();
  const [isPending, startTransition] = useTransition();

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isPending) return;
    setSubmitError(undefined);
    const formData = new FormData(event.currentTarget);

    startTransition(async () => {
      try {
        // Si sale bien, la action redirige al paso siguiente y no vuelve.
        const state = await choosePlanAction(formData);
        if (state.status === "error") setSubmitError(state.message);
      } catch (error) {
        unstable_rethrow(error);
        setSubmitError(CHOOSE_PLAN_ERROR);
      }
    });
  }

  return (
    <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
      <fieldset className="flex flex-col gap-2">
        <legend className="sr-only">Plan</legend>
        {PLAN_OPTIONS.map((plan) => {
          const isAvailable = plan.value === BETA_PLAN;
          const nameId = `plan-${plan.value}-name`;
          const detailsId = `plan-${plan.value}-details`;
          return (
            <label
              key={plan.value}
              className={cn(
                "flex items-start gap-3 rounded-xl border border-gray-300 p-3 transition",
                "has-[:checked]:border-brand-teal has-[:checked]:bg-brand-teal/5 has-[:checked]:ring-1 has-[:checked]:ring-brand-teal",
                isAvailable ? "cursor-pointer" : "cursor-default opacity-60",
              )}
            >
              <input
                type="radio"
                name="plan"
                value={plan.value}
                defaultChecked={isAvailable}
                disabled={!isAvailable}
                aria-labelledby={nameId}
                aria-describedby={detailsId}
                className="mt-1 accent-brand-teal"
              />
              {/* El nombre del radio es sólo el del plan; precio y límites van
                  como descripción, para que el lector de pantalla no los pegue. */}
              <span className="flex flex-col">
                <span id={nameId} className="font-semibold text-brand-ink">
                  {plan.name}
                </span>
                <span id={detailsId} className="flex flex-col">
                  <span className="text-sm text-brand-ink">{plan.price}</span>
                  <span className="text-[13px] text-brand-gray">
                    {plan.limits}
                  </span>
                </span>
              </span>
            </label>
          );
        })}
      </fieldset>

      <p className="rounded-lg bg-brand-surface px-3 py-2 text-[13px] text-brand-gray">
        Durante la beta, todas las cuentas empiezan en Gratis y los planes de
        pago se activan a pedido.
      </p>

      {submitError && (
        <p
          role="alert"
          className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700"
        >
          {submitError}
        </p>
      )}

      <div className="flex flex-col gap-2">
        <Button type="submit" className="w-full" disabled={isPending}>
          {isPending ? (
            <>
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              Guardando…
            </>
          ) : (
            "Continuar"
          )}
        </Button>
        {/* «Atrás» muestra «Tus datos» con lo guardado (D-10). */}
        <Button asChild variant="outline" className="w-full text-brand-ink">
          <Link href="/onboarding?paso=datos">Atrás</Link>
        </Button>
      </div>
    </form>
  );
}
