import type { ULID } from "ulid";
import { z } from "zod";
import type { AuthorizedRequest } from "../../../authorization/application/authorize-request.usecase";
import { INVALID_REQUEST } from "../../../http/messages";
import type { ISchedules } from "../domain/repository/schedule.repository";
import {
  type WeeklyScheduleVO,
  weeklyScheduleSchema,
} from "../domain/value-objects/weekly-schedule.vo";
import { attendsInClinic } from "./doctor-in-clinic";

export const saveScheduleInputSchema = z.object(
  { weeklySchedule: weeklyScheduleSchema },
  { error: INVALID_REQUEST },
);

export type SaveScheduleResult =
  | { kind: "saved"; weeklySchedule: WeeklyScheduleVO }
  | { kind: "not-doctor" };

export class SaveScheduleUseCase {
  constructor(
    private readonly schedules: Pick<ISchedules, "save">,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async execute(
    request: Pick<AuthorizedRequest, "user" | "directMembership">,
    clinicId: ULID,
    weeklySchedule: WeeklyScheduleVO,
  ): Promise<SaveScheduleResult> {
    if (!attendsInClinic(request) || !request.directMembership) {
      return { kind: "not-doctor" };
    }

    await this.schedules.save({
      userId: request.user.id,
      clinicId,
      accountId: request.directMembership.accountId,
      weeklySchedule,
      updatedAt: this.now(),
    });
    return { kind: "saved", weeklySchedule };
  }
}
