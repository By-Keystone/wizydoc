import type { DynamoDBDocumentClient } from "@aws-sdk/lib-dynamodb";
import type { ULID } from "ulid";
import { clinicPk, scheduleGsi1Sk } from "../../../../../dynamodb/keys";
import { queryAllPages } from "../../../../../dynamodb/query-all-pages";
import type { IClinicSchedules } from "../../../application/ports/clinic-schedules.port";

/** GSI1 agrupa bajo `CLINIC#<id>` los horarios de la sede. */
const CLINIC_INDEX = "GSI1";
const SCHEDULE_KEY_PREFIX = scheduleGsi1Sk("");
const SCHEDULE_ITEM_TYPE = "SCHEDULE";

// Sólo lo que se usa del ítem que escribe `doctors`: la prueba de contrato
// comprueba que coincide.
interface ScheduledUserItem {
  ItemType: string;
  UserId: ULID;
}

export class DynamoDBClinicSchedules implements IClinicSchedules {
  constructor(
    private readonly client: DynamoDBDocumentClient,
    private readonly tableName: string,
  ) {}

  async findScheduledUserIds(clinicId: ULID): Promise<ULID[]> {
    const items = await queryAllPages<ScheduledUserItem>(this.client, {
      TableName: this.tableName,
      IndexName: CLINIC_INDEX,
      KeyConditionExpression:
        "#GSI1PK = :clinic AND begins_with(#GSI1SK, :schedule)",
      ProjectionExpression: "#ItemType, #UserId",
      ExpressionAttributeNames: {
        "#GSI1PK": "GSI1PK",
        "#GSI1SK": "GSI1SK",
        "#ItemType": "ItemType",
        "#UserId": "UserId",
      },
      ExpressionAttributeValues: {
        ":clinic": clinicPk(clinicId),
        ":schedule": SCHEDULE_KEY_PREFIX,
      },
    });
    return items
      .filter(({ ItemType }) => ItemType === SCHEDULE_ITEM_TYPE)
      .map(({ UserId }) => UserId);
  }
}
