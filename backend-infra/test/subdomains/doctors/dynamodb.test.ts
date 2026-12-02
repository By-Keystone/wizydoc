import assert from "node:assert/strict";
import { test } from "node:test";
import type { GetCommandInput, PutCommandInput } from "@aws-sdk/lib-dynamodb";
import { weeklyScheduleSchema } from "../../../src/subdomains/doctors/domain/value-objects/weekly-schedule.vo";
import { ScheduleRepository } from "../../../src/subdomains/doctors/infrastructure/persistence/dynamodb/schedule.repository";
import { sequenceClient } from "../../fakes";

const USER_ID = "01M6MSQWFCK15Q3X04AQEQ0SFY";
const CLINIC_ID = "01M6MSQWFCK15Q3X04AQEQ0SC1";
const ACCOUNT_ID = "01M6MSQWFCK15Q3X04AQEQ0S8Q";
const weeklySchedule = weeklyScheduleSchema.parse([
  { dayOfWeek: 1, startTime: "09:00", endTime: "13:00" },
]);

test("el horario se guarda en la partición del médico, uno por sede, indexado por sede, y reemplaza el anterior", async () => {
  const { client, inputs } = sequenceClient({});

  await new ScheduleRepository(client, "MainTable").save({
    userId: USER_ID,
    clinicId: CLINIC_ID,
    accountId: ACCOUNT_ID,
    weeklySchedule,
    updatedAt: new Date("2026-11-30T15:00:00.000Z"),
  });

  const [put] = inputs as PutCommandInput[];
  assert.equal(put.ConditionExpression, undefined);
  assert.deepEqual(put.Item, {
    PK: `USER#${USER_ID}`,
    SK: `SCHEDULE#${CLINIC_ID}`,
    ItemType: "SCHEDULE",
    UserId: USER_ID,
    ClinicId: CLINIC_ID,
    AccountId: ACCOUNT_ID,
    WeeklySchedule: [{ DayOfWeek: 1, StartTime: "09:00", EndTime: "13:00" }],
    UpdatedAt: "2026-11-30T15:00:00.000Z",
    GSI1PK: `CLINIC#${CLINIC_ID}`,
    GSI1SK: `SCHEDULE#${USER_ID}`,
  });
});

test("el horario se lee con lectura consistente, con la misma clave, y sin el ítem no hay horario", async () => {
  const found = sequenceClient({
    Item: {
      ItemType: "SCHEDULE",
      WeeklySchedule: [{ DayOfWeek: 1, StartTime: "09:00", EndTime: "13:00" }],
    },
  });

  const schedule = await new ScheduleRepository(
    found.client,
    "MainTable",
  ).findWeeklySchedule(USER_ID, CLINIC_ID);
  const none = await new ScheduleRepository(
    sequenceClient({}).client,
    "MainTable",
  ).findWeeklySchedule(USER_ID, CLINIC_ID);

  const [get] = found.inputs as GetCommandInput[];
  assert.deepEqual(get.Key, {
    PK: `USER#${USER_ID}`,
    SK: `SCHEDULE#${CLINIC_ID}`,
  });
  assert.equal(get.ConsistentRead, true);
  assert.deepEqual(schedule, [
    { dayOfWeek: 1, startTime: "09:00", endTime: "13:00" },
  ]);
  assert.equal(none, undefined);
});
