import type { ULID } from "ulid";
import type { Plan, Subscription } from "../subscription.entity";

export interface ISubscriptions {
  // false si la cuenta ya tenía plan: no lo pisa.
  createIfAbsent(subscription: Subscription): Promise<boolean>;
  findPlan(accountId: ULID): Promise<Plan | undefined>;
}
