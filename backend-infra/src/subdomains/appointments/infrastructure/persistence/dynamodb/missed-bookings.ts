import { ConditionalCheckFailedException } from "@aws-sdk/client-dynamodb";
import {
  type DynamoDBDocumentClient,
  PutCommand,
  QueryCommand,
} from "@aws-sdk/lib-dynamodb";
import type { ULID } from "ulid";
import { clinicMonthOf, toWallTime } from "../../../../../clinic-time";
import { toEpochSeconds } from "../../../../../dynamodb/epoch-seconds";
import {
  type MissedBookingSk,
  type MissedBookingsPk,
  missedBookingSk,
  missedBookingsOfClinicOnPrefix,
  missedBookingsPk,
} from "../../../../../dynamodb/keys";
import type { IMissedBookings } from "../../../application/ports/missed-bookings.port";

const MISSED_BOOKING_ITEM_TYPE = "MISSED_BOOKING";
// Se borran solas al año: el número sólo se muestra del mes en curso.
const RETENTION_DAYS = 366;
const MILLISECONDS_PER_DAY = 24 * 60 * 60 * 1000;

export interface MissedBookingDynamoDBSchema {
  PK: MissedBookingsPk;
  SK: MissedBookingSk;
  ItemType: typeof MISSED_BOOKING_ITEM_TYPE;
  AccountId: ULID;
  ClinicId: ULID;
  CreatedAt: string;
  DeleteAfter: number;
}

export class DynamoDBMissedBookings implements IMissedBookings {
  constructor(
    private readonly client: DynamoDBDocumentClient,
    private readonly tableName: string,
  ) {}

  async countForClinicOn(
    accountId: ULID,
    clinicId: ULID,
    at: Date,
  ): Promise<number> {
    // Como mucho 50 por sede y día: una sola página alcanza. El número de la
    // siguiente es esta cuenta: los ítems del día son 00, 01… sin huecos.
    const { Count = 0 } = await this.client.send(
      new QueryCommand({
        TableName: this.tableName,
        KeyConditionExpression: "#PK = :month AND begins_with(#SK, :day)",
        ExpressionAttributeNames: { "#PK": "PK", "#SK": "SK" },
        ExpressionAttributeValues: {
          ":month": missedBookingsPk(accountId, clinicMonthOf(at)),
          ":day": missedBookingsOfClinicOnPrefix(clinicId, toWallTime(at).date),
        },
        Select: "COUNT",
        ConsistentRead: true,
      }),
    );
    return Count;
  }

  async record(
    accountId: ULID,
    clinicId: ULID,
    at: Date,
    numberInDay: number,
  ): Promise<boolean> {
    const item: MissedBookingDynamoDBSchema = {
      PK: missedBookingsPk(accountId, clinicMonthOf(at)),
      SK: missedBookingSk(clinicId, toWallTime(at).date, numberInDay),
      ItemType: MISSED_BOOKING_ITEM_TYPE,
      AccountId: accountId,
      ClinicId: clinicId,
      CreatedAt: at.toISOString(),
      DeleteAfter: toEpochSeconds(
        new Date(at.getTime() + RETENTION_DAYS * MILLISECONDS_PER_DAY),
      ),
    };
    try {
      await this.client.send(
        new PutCommand({
          TableName: this.tableName,
          Item: item,
          // El número del día es la regla: otra visita a la vez no lo pisa.
          ConditionExpression: "attribute_not_exists(PK)",
        }),
      );
      return true;
    } catch (error) {
      if (error instanceof ConditionalCheckFailedException) return false;
      throw error;
    }
  }
}
