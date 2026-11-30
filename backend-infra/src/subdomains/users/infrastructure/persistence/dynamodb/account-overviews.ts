import {
  type DynamoDBDocumentClient,
  QueryCommand,
} from "@aws-sdk/lib-dynamodb";
import type { ULID } from "ulid";
import {
  accountPk,
  NO_SORT_KEY,
  SUBSCRIPTION_SK,
} from "../../../../../dynamodb/keys";
import type {
  AccountOverview,
  IAccountOverviews,
} from "../../../application/ports/account-overview.port";
import { ACCOUNT_ITEM_TYPE } from "./account.schema";

// Del plan sólo importa que exista: su ítem completo lo declara `accounts`, que
// lo escribe.
const SUBSCRIPTION_ITEM_TYPE = "SUBSCRIPTION";

interface AccountPartitionItem {
  SK: string;
  ItemType: string;
  OwnerUserId?: ULID;
}

export class DynamoDBAccountOverviews implements IAccountOverviews {
  constructor(
    private readonly client: DynamoDBDocumentClient,
    private readonly tableName: string,
  ) {}

  // La cuenta y su plan están en la misma partición: una sola consulta, con
  // lectura consistente para ver un plan recién guardado.
  async findByAccountId(accountId: ULID): Promise<AccountOverview | undefined> {
    const { Items = [] } = await this.client.send(
      new QueryCommand({
        TableName: this.tableName,
        KeyConditionExpression: "#PK = :pk",
        ProjectionExpression: "#SK, #ItemType, #OwnerUserId",
        ExpressionAttributeNames: {
          "#PK": "PK",
          "#SK": "SK",
          "#ItemType": "ItemType",
          "#OwnerUserId": "OwnerUserId",
        },
        ExpressionAttributeValues: { ":pk": accountPk(accountId) },
        ConsistentRead: true,
      }),
    );

    const items = Items as AccountPartitionItem[];
    const account = items.find(
      (item) => item.SK === NO_SORT_KEY && item.ItemType === ACCOUNT_ITEM_TYPE,
    );
    if (!account?.OwnerUserId) return undefined;
    return {
      ownerUserId: account.OwnerUserId,
      hasPlan: items.some(
        (item) =>
          item.SK === SUBSCRIPTION_SK &&
          item.ItemType === SUBSCRIPTION_ITEM_TYPE,
      ),
    };
  }
}
