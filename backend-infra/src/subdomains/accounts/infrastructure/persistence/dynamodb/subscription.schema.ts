import type {
  AccountPk,
  SubscriptionPlanGsi1Pk,
  SubscriptionSk,
} from "../../../../../dynamodb/keys";
import type { Plan } from "../../../domain/subscription.entity";

export const SUBSCRIPTION_ITEM_TYPE = "SUBSCRIPTION";

export interface SubscriptionDynamoDBSchema {
  PK: AccountPk;
  SK: SubscriptionSk;
  ItemType: typeof SUBSCRIPTION_ITEM_TYPE;
  Plan: Plan;
  CreatedAt: string;
  GSI1PK: SubscriptionPlanGsi1Pk;
  GSI1SK: AccountPk;
}
