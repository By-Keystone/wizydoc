import type { ULID } from "ulid";
import type {
  ClinicPk,
  ScheduleGsi1Sk,
  ScheduleSk,
  UserPk,
} from "../../../../../dynamodb/keys";

export const SCHEDULE_ITEM_TYPE = "SCHEDULE";

export interface ScheduleBlockDynamoDBSchema {
  DayOfWeek: number;
  StartTime: string;
  EndTime: string;
}

// En la partición del médico, uno por sede.
export interface ScheduleDynamoDBSchema {
  PK: UserPk;
  SK: ScheduleSk;
  ItemType: typeof SCHEDULE_ITEM_TYPE;
  UserId: ULID;
  ClinicId: ULID;
  AccountId: ULID;
  WeeklySchedule: ScheduleBlockDynamoDBSchema[];
  UpdatedAt: string;
  // GSI1: los horarios de una sede, para el booking.
  GSI1PK: ClinicPk;
  GSI1SK: ScheduleGsi1Sk;
}
