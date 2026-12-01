import type { ULID } from "ulid";
import type { Schedule } from "../schedule.entity";
import type { WeeklyScheduleVO } from "../value-objects/weekly-schedule.vo";

export interface ISchedules {
  // Reemplaza el horario anterior de ese médico en esa sede, si había.
  save(schedule: Schedule): Promise<void>;
  findWeeklySchedule(
    userId: ULID,
    clinicId: ULID,
  ): Promise<WeeklyScheduleVO | undefined>;
}
