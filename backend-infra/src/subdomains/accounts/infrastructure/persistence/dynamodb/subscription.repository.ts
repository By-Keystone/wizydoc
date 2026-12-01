import {
  type DynamoDBDocumentClient,
  GetCommand,
  PutCommand,
} from "@aws-sdk/lib-dynamodb";
import type { ULID } from "ulid";
import { accountPk, SUBSCRIPTION_SK } from "../../../../../dynamodb/keys";
import { isLostRace } from "../../../../../dynamodb/lost-race";
import type { ISubscriptions } from "../../../domain/repository/subscription.repository";
import type { Plan, Subscription } from "../../../domain/subscription.entity";
import { fromSubscriptionToDynamo } from "./subscription.mappers";
import { SUBSCRIPTION_ITEM_TYPE } from "./subscription.schema";

export class SubscriptionRepository implements ISubscriptions {
  constructor(
    private readonly client: DynamoDBDocumentClient,
    private readonly tableName: string,
  ) {}

  async createIfAbsent(subscription: Subscription): Promise<boolean> {
    try {
      await this.client.send(
        new PutCommand({
          TableName: this.tableName,
          Item: fromSubscriptionToDynamo(subscription),
          // Dos pedidos a la vez, o uno repetido, crean un solo plan.
          ConditionExpression: "attribute_not_exists(PK)",
        }),
      );
      return true;
    } catch (error) {
      if (isLostRace(error)) return false;
      throw error;
    }
  }

  async findPlan(accountId: ULID): Promise<Plan | undefined> {
    const { Item } = await this.client.send(
      new GetCommand({
        TableName: this.tableName,
        Key: { PK: accountPk(accountId), SK: SUBSCRIPTION_SK },
        ProjectionExpression: "#ItemType, #Plan",
        ExpressionAttributeNames: { "#ItemType": "ItemType", "#Plan": "Plan" },
        ConsistentRead: true,
      }),
    );
    return Item?.ItemType === SUBSCRIPTION_ITEM_TYPE
      ? (Item.Plan as Plan)
      : undefined;
  }
}
