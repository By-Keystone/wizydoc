import { type DynamoDBDocumentClient, GetCommand } from "@aws-sdk/lib-dynamodb";
import type { ULID } from "ulid";
import { accountPk, SUBSCRIPTION_SK } from "../../../../../dynamodb/keys";
import type { IAccountPlans } from "../../../application/ports/account-plans.port";
import type { AccountPlan } from "../../../domain/monthly-cap";

// La suscripción la escribe `accounts`: sólo lo que se usa, con su prueba de
// contrato.
const SUBSCRIPTION_ITEM_TYPE = "SUBSCRIPTION";

interface SubscriptionItem {
  ItemType: string;
  Plan: AccountPlan;
}

export class DynamoDBAccountPlans implements IAccountPlans {
  constructor(
    private readonly client: DynamoDBDocumentClient,
    private readonly tableName: string,
  ) {}

  async findPlan(accountId: ULID): Promise<AccountPlan | undefined> {
    const { Item } = await this.client.send(
      new GetCommand({
        TableName: this.tableName,
        Key: { PK: accountPk(accountId), SK: SUBSCRIPTION_SK },
        ProjectionExpression: "#ItemType, #Plan",
        ExpressionAttributeNames: { "#ItemType": "ItemType", "#Plan": "Plan" },
      }),
    );
    const item = Item as SubscriptionItem | undefined;
    return item?.ItemType === SUBSCRIPTION_ITEM_TYPE ? item.Plan : undefined;
  }
}
