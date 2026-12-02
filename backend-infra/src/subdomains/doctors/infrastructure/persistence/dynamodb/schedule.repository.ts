import {
  type DynamoDBDocumentClient,
  GetCommand,
  PutCommand,
} from "@aws-sdk/lib-dynamodb";
import type { ULID } from "ulid";
import { scheduleSk, userPk } from "../../../../../dynamodb/keys";
import type { ISchedules } from "../../../domain/repository/schedule.repository";
import type { Schedule } from "../../../domain/schedule.entity";
import type { WeeklyScheduleVO } from "../../../domain/value-objects/weekly-schedule.vo";
import {
  fromDynamoToWeeklySchedule,
  fromScheduleToDynamo,
} from "./schedule.mappers";
import {
  SCHEDULE_ITEM_TYPE,
  type ScheduleDynamoDBSchema,
} from "./schedule.schema";

export class ScheduleRepository implements ISchedules {
  constructor(
    private readonly client: DynamoDBDocumentClient,
    private readonly tableName: string,
  ) {}

  async save(schedule: Schedule): Promise<void> {
    await this.client.send(
      new PutCommand({
        TableName: this.tableName,
        Item: fromScheduleToDynamo(schedule),
      }),
    );
  }

  async findWeeklySchedule(
    userId: ULID,
    clinicId: ULID,
  ): Promise<WeeklyScheduleVO | undefined> {
    const { Item } = await this.client.send(
      new GetCommand({
        TableName: this.tableName,
        Key: { PK: userPk(userId), SK: scheduleSk(clinicId) },
        ProjectionExpression: "#ItemType, #WeeklySchedule",
        ExpressionAttributeNames: {
          "#ItemType": "ItemType",
          "#WeeklySchedule": "WeeklySchedule",
        },
        // Para que la app vea el horario recién guardado al volver.
        ConsistentRead: true,
      }),
    );
    const schedule = Item as
      | Pick<ScheduleDynamoDBSchema, "ItemType" | "WeeklySchedule">
      | undefined;
    if (schedule?.ItemType !== SCHEDULE_ITEM_TYPE) return undefined;
    return fromDynamoToWeeklySchedule(schedule.WeeklySchedule);
  }
}
