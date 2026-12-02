import { type DynamoDBDocumentClient, GetCommand } from "@aws-sdk/lib-dynamodb";
import type { ULID } from "ulid";
import { accountPk, NO_SORT_KEY } from "../../../../../dynamodb/keys";
import type { IAccountOwners } from "../../../application/ports/account-owners.port";

// Sólo lo que `organizations` lee del ítem de la cuenta, que escribe `users`. La
// prueba de contrato comprueba que coincide.
const ACCOUNT_ITEM_TYPE = "ACCOUNT";

export class DynamoDBAccountOwners implements IAccountOwners {
  constructor(
    private readonly client: DynamoDBDocumentClient,
    private readonly tableName: string,
  ) {}

  async findOwnerUserId(accountId: ULID): Promise<ULID | undefined> {
    const { Item } = await this.client.send(
      new GetCommand({
        TableName: this.tableName,
        Key: { PK: accountPk(accountId), SK: NO_SORT_KEY },
        ProjectionExpression: "#ItemType, #OwnerUserId",
        ExpressionAttributeNames: {
          "#ItemType": "ItemType",
          "#OwnerUserId": "OwnerUserId",
        },
      }),
    );
    return Item?.ItemType === ACCOUNT_ITEM_TYPE
      ? (Item.OwnerUserId as ULID)
      : undefined;
  }
}
