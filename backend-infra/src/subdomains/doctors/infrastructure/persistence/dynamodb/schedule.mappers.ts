import {
  clinicPk,
  scheduleGsi1Sk,
  scheduleSk,
  userPk,
} from "../../../../../dynamodb/keys";
import type { Schedule } from "../../../domain/schedule.entity";
import type { WeeklyScheduleVO } from "../../../domain/value-objects/weekly-schedule.vo";
import {
  SCHEDULE_ITEM_TYPE,
  type ScheduleBlockDynamoDBSchema,
  type ScheduleDynamoDBSchema,
} from "./schedule.schema";

export const fromScheduleToDynamo = ({
  userId,
  clinicId,
  accountId,
  weeklySchedule,
  updatedAt,
}: Schedule): ScheduleDynamoDBSchema => ({
  PK: userPk(userId),
  SK: scheduleSk(clinicId),
  ItemType: SCHEDULE_ITEM_TYPE,
  UserId: userId,
  ClinicId: clinicId,
  AccountId: accountId,
  WeeklySchedule: weeklySchedule.map(({ dayOfWeek, startTime, endTime }) => ({
    DayOfWeek: dayOfWeek,
    StartTime: startTime,
    EndTime: endTime,
  })),
  UpdatedAt: updatedAt.toISOString(),
  GSI1PK: clinicPk(clinicId),
  GSI1SK: scheduleGsi1Sk(userId),
});

// Lo guardado ya pasó por el value object al escribirse: se lee tal cual, en
// el orden en que se guardó (por día y hora de inicio).
export const fromDynamoToWeeklySchedule = (
  blocks: ScheduleBlockDynamoDBSchema[],
): WeeklyScheduleVO =>
  blocks.map(({ DayOfWeek, StartTime, EndTime }) => ({
    dayOfWeek: DayOfWeek,
    startTime: StartTime,
    endTime: EndTime,
  })) as WeeklyScheduleVO;
