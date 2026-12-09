import type { WallTime } from "../../../clinic-time";
import { dayOfWeekOf } from "../../../clinic-time";
import { SLOT_DURATION_MINUTES } from "./appointment.entity";

/** El portal ofrece horarios hasta esta cantidad de días desde hoy. */
export const MAX_DAYS_AHEAD = 366;

export interface ScheduleBlock {
  dayOfWeek: number;
  startTime: string;
  endTime: string;
}

const toMinutes = (time: string): number => {
  const [hours, minutes] = time.split(":").map(Number);
  return hours * 60 + minutes;
};

const toTime = (minutes: number): string =>
  `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;

/**
 * Los bloques libres de un día, como el api de Railway: de 30 minutos desde
 * el inicio de cada rango del horario hasta que el siguiente ya no cabe, sin
 * los tomados ni los que ya empezaron. Un día anterior a hoy no tiene ninguno.
 */
export const freeSlotsOf = (
  date: string,
  schedule: ScheduleBlock[],
  taken: ReadonlySet<string>,
  now: WallTime,
): string[] => {
  if (date < now.date) return [];
  const dayOfWeek = dayOfWeekOf(date);
  const slots = new Set<string>();
  for (const block of schedule) {
    if (block.dayOfWeek !== dayOfWeek) continue;
    const end = toMinutes(block.endTime);
    for (
      let minute = toMinutes(block.startTime);
      minute + SLOT_DURATION_MINUTES <= end;
      minute += SLOT_DURATION_MINUTES
    ) {
      const time = toTime(minute);
      if (taken.has(`${date}T${time}`)) continue;
      if (date === now.date && time <= now.time) continue;
      slots.add(time);
    }
  }
  return [...slots].sort();
};
