import {
  accountPk,
  SUBSCRIPTION_SK,
  subscriptionPlanGsi1Pk,
} from "../../../../../dynamodb/keys";
import type { Subscription } from "../../../domain/subscription.entity";
import {
  SUBSCRIPTION_ITEM_TYPE,
  type SubscriptionDynamoDBSchema,
} from "./subscription.schema";

export const fromSubscriptionToDynamo = ({
  accountId,
  plan,
  createdAt,
}: Subscription): SubscriptionDynamoDBSchema => ({
  PK: accountPk(accountId),
  SK: SUBSCRIPTION_SK,
  ItemType: SUBSCRIPTION_ITEM_TYPE,
  Plan: plan,
  CreatedAt: createdAt.toISOString(),
  GSI1PK: subscriptionPlanGsi1Pk(plan),
  GSI1SK: accountPk(accountId),
});
