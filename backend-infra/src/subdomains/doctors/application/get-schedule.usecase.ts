import type { ULID } from "ulid";
import type { AuthorizedRequest } from "../../../authorization/application/authorize-request.usecase";
import type { ISchedules } from "../domain/repository/schedule.repository";
import type { WeeklyScheduleVO } from "../domain/value-objects/weekly-schedule.vo";
import { attendsInClinic } from "./doctor-in-clinic";

export type GetScheduleResult =
  | { kind: "found"; weeklySchedule: WeeklyScheduleVO | null }
  | { kind: "not-doctor" };

export class GetScheduleUseCase {
  constructor(
    private readonly schedules: Pick<ISchedules, "findWeeklySchedule">,
  ) {}

  async execute(
    request: Pick<AuthorizedRequest, "user" | "directMembership">,
    clinicId: ULID,
  ): Promise<GetScheduleResult> {
    if (!attendsInClinic(request)) return { kind: "not-doctor" };
    const weeklySchedule = await this.schedules.findWeeklySchedule(
      request.user.id,
      clinicId,
    );
    return { kind: "found", weeklySchedule: weeklySchedule ?? null };
  }
}
