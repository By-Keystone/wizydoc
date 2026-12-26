import type { DynamoDBDocumentClient } from "@aws-sdk/lib-dynamodb";
import type { ULID } from "ulid";
import {
  APPOINTMENT_GSI_SK_UPPER_BOUND,
  appointmentGsiSkBound,
  clinicPk,
} from "../../../../../dynamodb/keys";
import { queryAllPages } from "../../../../../dynamodb/query-all-pages";
import type { IPendingAppointments } from "../../../application/ports/pending-appointments.port";

// Sólo lo que se cuenta de la cita, que escribe `appointments`.
const APPOINTMENT_ITEM_TYPE = "APPOINTMENT";
const PENDING_STATUSES = ["PENDING", "CONFIRMED"];

interface AppointmentItem {
  ItemType: string;
  DoctorUserId: ULID;
  Status: string;
}

export class DynamoDBPendingAppointments implements IPendingAppointments {
  constructor(
    private readonly client: DynamoDBDocumentClient,
    private readonly tableName: string,
  ) {}

  async countPending(
    clinicId: ULID,
    doctorUserId: ULID,
    from: Date,
  ): Promise<number> {
    const items = await queryAllPages<AppointmentItem>(this.client, {
      TableName: this.tableName,
      IndexName: "GSI1",
      KeyConditionExpression:
        "GSI1PK = :clinic AND GSI1SK BETWEEN :from AND :to",
      FilterExpression: "DoctorUserId = :doctor",
      ProjectionExpression: "ItemType, DoctorUserId, #Status",
      ExpressionAttributeNames: { "#Status": "Status" },
      ExpressionAttributeValues: {
        ":clinic": clinicPk(clinicId),
        ":from": appointmentGsiSkBound(from),
        ":to": APPOINTMENT_GSI_SK_UPPER_BOUND,
        ":doctor": doctorUserId,
      },
    });
    return items.filter(
      ({ ItemType, Status }) =>
        ItemType === APPOINTMENT_ITEM_TYPE && PENDING_STATUSES.includes(Status),
    ).length;
  }
}
