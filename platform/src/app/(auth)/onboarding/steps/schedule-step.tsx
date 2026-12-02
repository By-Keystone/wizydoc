"use client";

import {
  hasScheduleErrors,
  type ScheduleByDay,
  toBlocks,
  toScheduleByDay,
  validateSchedule,
} from "@/components/clinic/availability/validate-schedule";
import { WeeklyScheduleEditor } from "@/components/clinic/availability/weekly-schedule-editor";
import { Button } from "@/components/ui/button";
import { saveScheduleAction } from "@/lib/actions/onboarding/save-schedule.action";
import { skipScheduleAction } from "@/lib/actions/onboarding/skip-schedule.action";
import type { ActionState } from "@/lib/actions/types";
import type { AvailabilityBlock } from "@/lib/api/availability/types";
import {
  EMPTY_SCHEDULE_ERROR,
  FINISH_ONBOARDING_ERROR,
} from "@/lib/onboarding/messages";
import { Loader2 } from "lucide-react";
import { unstable_rethrow } from "next/navigation";
import { useState, useTransition } from "react";

interface Props {
  /** El horario ya guardado en la sede, si volvió a este paso; si no, vacío. */
  saved: AvailabilityBlock[];
}

type Choice = "save" | "skip";

/**
 * Paso 4 del onboarding (D-17 a D-20 de docs/features/onboarding-por-pasos/plan.md).
 * Empieza vacío, sin horario sugerido: uno aceptado sin revisar llenaría la
 * agenda a horas en que el médico no atiende (PRD 4.5).
 */
export function ScheduleStep({ saved }: Props) {
  const [schedule, setSchedule] = useState<ScheduleByDay>(
    toScheduleByDay(saved),
  );
  const [hasAttemptedSave, setHasAttemptedSave] = useState(false);
  const [submitError, setSubmitError] = useState<string>();
  const [pendingChoice, setPendingChoice] = useState<Choice>();
  const [isPending, startTransition] = useTransition();
  const errors = hasAttemptedSave ? validateSchedule(schedule) : { rows: {} };

  function changeSchedule(next: ScheduleByDay) {
    setSchedule(next);
    setSubmitError(undefined);
  }

  // Si sale bien, la action entra al panel y no vuelve.
  function run(choice: Choice, action: () => Promise<ActionState>) {
    setSubmitError(undefined);
    setPendingChoice(choice);
    startTransition(async () => {
      try {
        const state = await action();
        if (state.status === "error") setSubmitError(state.message);
      } catch (error) {
        unstable_rethrow(error);
        setSubmitError(FINISH_ONBOARDING_ERROR);
      }
    });
  }

  function handleSave() {
    if (isPending) return;
    setHasAttemptedSave(true);
    const blocks = toBlocks(schedule);
    if (blocks.length === 0) {
      setSubmitError(EMPTY_SCHEDULE_ERROR);
      return;
    }
    if (hasScheduleErrors(validateSchedule(schedule))) return;
    run("save", () => saveScheduleAction(blocks));
  }

  function handleSkip() {
    if (isPending) return;
    run("skip", skipScheduleAction);
  }

  return (
    <div className="flex flex-col gap-4">
      <WeeklyScheduleEditor
        schedule={schedule}
        onChange={changeSchedule}
        errors={errors}
      />

      {(submitError ?? errors.total) && (
        <p
          role="alert"
          className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700"
        >
          {submitError ?? errors.total}
        </p>
      )}

      <div className="flex flex-col gap-2">
        <Button
          type="button"
          className="w-full"
          disabled={isPending}
          onClick={handleSave}
        >
          {isPending && pendingChoice === "save" ? (
            <>
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              Guardando…
            </>
          ) : (
            "Guardar horario"
          )}
        </Button>
        <Button
          type="button"
          variant="outline"
          className="w-full text-brand-ink"
          disabled={isPending}
          onClick={handleSkip}
        >
          {isPending && pendingChoice === "skip" ? (
            <>
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              Terminando…
            </>
          ) : (
            "Lo hago después"
          )}
        </Button>
      </div>
    </div>
  );
}
