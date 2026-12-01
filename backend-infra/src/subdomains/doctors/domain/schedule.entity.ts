import type { ULID } from "ulid";
import type { WeeklyScheduleVO } from "./value-objects/weekly-schedule.vo";

/** Cuándo atiende un médico en una sede, en hora de pared de la sede. */
export interface Schedule {
  userId: ULID;
  clinicId: ULID;
  accountId: ULID;
  weeklySchedule: WeeklyScheduleVO;
  updatedAt: Date;
}
