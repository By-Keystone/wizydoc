"use client";

import { useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { AvailabilityBlock } from "@/lib/api/availability/types";
import { saveAvailability } from "@/lib/actions/availability/save-availability.action";
import { toast } from "@/lib/toast";
import {
  hasScheduleErrors,
  type ScheduleByDay,
  toBlocks,
  toScheduleByDay,
  validateSchedule,
} from "./validate-schedule";
import { WeeklyScheduleEditor } from "./weekly-schedule-editor";

interface Props {
  initial: AvailabilityBlock[];
}

export function AvailabilityEditor({ initial }: Props) {
  const { clinicId } = useParams<{ clinicId: string }>();
  const router = useRouter();
  const [schedule, setSchedule] = useState<ScheduleByDay>(
    toScheduleByDay(initial),
  );
  const [pending, setPending] = useState(false);
  const [hasAttemptedSave, setHasAttemptedSave] = useState(false);
  const errors = hasAttemptedSave ? validateSchedule(schedule) : { rows: {} };

  async function handleSave() {
    setHasAttemptedSave(true);
    if (hasScheduleErrors(validateSchedule(schedule))) return;
    setPending(true);

    const blocks = toBlocks(schedule);

    const result = await saveAvailability(clinicId, blocks);
    setPending(false);

    if (result.status === "success") {
      toast.success("Disponibilidad guardada correctamente");
      return;
    }
    if (result.status === "auth-expired") {
      toast.error("Tu sesión ha expirado. Vuelve a iniciar sesión.");
      router.push("/login");
      return;
    }
    if (result.status === "error") {
      toast.error(result.message);
    }
  }

  return (
    <div className="max-w-2xl">
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-brand-teal-dark">
          Mi Disponibilidad
        </h1>
        <p className="mt-1 text-sm text-brand-gray">
          Define tus horarios de atención en esta sede. Puedes agregar varios
          rangos por día (por ejemplo, mañana y tarde).
        </p>
      </div>

      <div className="flex flex-col gap-4 rounded-2xl border border-gray-200 bg-white p-6 shadow-sm">
        <WeeklyScheduleEditor
          schedule={schedule}
          onChange={setSchedule}
          errors={errors}
        />
      </div>

      {errors.total && (
        <p className="mt-4 text-sm text-red-700" role="alert">
          {errors.total}
        </p>
      )}

      <Button onClick={handleSave} disabled={pending} className="mt-6">
        {pending ? (
          <>
            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            Guardando...
          </>
        ) : (
          "Guardar disponibilidad"
        )}
      </Button>
    </div>
  );
}
