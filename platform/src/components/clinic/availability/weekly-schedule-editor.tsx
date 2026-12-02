"use client";

import { cn } from "@/lib/utils";
import { Plus, Trash2 } from "lucide-react";
import type { ScheduleByDay, ScheduleErrors, Slot } from "./validate-schedule";

const DAYS = [
  { label: "Lunes", value: 1 },
  { label: "Martes", value: 2 },
  { label: "Miércoles", value: 3 },
  { label: "Jueves", value: 4 },
  { label: "Viernes", value: 5 },
  { label: "Sábado", value: 6 },
  { label: "Domingo", value: 0 },
];

function inputClassName(hasError: boolean) {
  return cn(
    "rounded-lg border px-3 py-1.5 text-sm outline-none focus:ring-2",
    hasError
      ? "border-red-500 focus:border-red-500 focus:ring-red-500/20"
      : "border-gray-300 focus:border-brand-teal focus:ring-brand-teal/20",
  );
}

interface Props {
  schedule: ScheduleByDay;
  onChange: (schedule: ScheduleByDay) => void;
  errors: ScheduleErrors;
}

/**
 * Los días y sus rangos, sin título ni guardado: lo usan «Mi disponibilidad»
 * y el paso «Tu horario» del onboarding (D-18 de
 * docs/features/onboarding-por-pasos/plan.md).
 */
export function WeeklyScheduleEditor({ schedule, onChange, errors }: Props) {
  function addSlot(day: number) {
    onChange({
      ...schedule,
      [day]: [
        ...(schedule[day] ?? []),
        { startTime: "09:00", endTime: "17:00" },
      ],
    });
  }

  function removeSlot(day: number, index: number) {
    onChange({
      ...schedule,
      [day]: (schedule[day] ?? []).filter((_, i) => i !== index),
    });
  }

  function updateSlot(
    day: number,
    index: number,
    field: keyof Slot,
    value: string,
  ) {
    onChange({
      ...schedule,
      [day]: (schedule[day] ?? []).map((slot, i) =>
        i === index ? { ...slot, [field]: value } : slot,
      ),
    });
  }

  return (
    <div className="flex flex-col gap-4">
      {DAYS.map(({ label, value }) => (
        <div
          key={value}
          className="border-b border-gray-100 pb-4 last:border-0 last:pb-0"
        >
          <div className="mb-2 flex items-center justify-between">
            <span className="text-sm font-medium text-brand-gray">{label}</span>
            <button
              type="button"
              onClick={() => addSlot(value)}
              className="flex items-center gap-1 text-xs font-medium text-brand-teal hover:text-brand-teal-dark"
            >
              <Plus className="h-3 w-3" />
              Agregar rango
            </button>
          </div>

          {!schedule[value]?.length ? (
            <p className="text-xs text-brand-gray">Sin disponibilidad</p>
          ) : (
            <div className="flex flex-col gap-2">
              {schedule[value].map((slot, i) => {
                const rowError = errors.rows[value]?.[i];
                const errorId = `availability-error-${value}-${i}`;
                const dayName = label.toLowerCase();
                return (
                  <div key={i} className="flex flex-col gap-1">
                    <div className="flex items-center gap-2">
                      <input
                        type="time"
                        aria-label={`Hora de inicio del ${dayName}`}
                        aria-describedby={rowError ? errorId : undefined}
                        aria-invalid={Boolean(rowError)}
                        value={slot.startTime}
                        onChange={(e) =>
                          updateSlot(value, i, "startTime", e.target.value)
                        }
                        className={inputClassName(Boolean(rowError))}
                      />
                      <span className="text-sm text-brand-gray">—</span>
                      <input
                        type="time"
                        aria-label={`Hora de fin del ${dayName}`}
                        aria-describedby={rowError ? errorId : undefined}
                        aria-invalid={Boolean(rowError)}
                        value={slot.endTime}
                        onChange={(e) =>
                          updateSlot(value, i, "endTime", e.target.value)
                        }
                        className={inputClassName(Boolean(rowError))}
                      />
                      <button
                        type="button"
                        aria-label={`Eliminar rango del ${dayName}`}
                        onClick={() => removeSlot(value, i)}
                        className="text-brand-gray transition-colors hover:text-red-500"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                    {rowError && (
                      <p
                        id={errorId}
                        className="text-xs text-red-700"
                        role="alert"
                      >
                        {rowError}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}
