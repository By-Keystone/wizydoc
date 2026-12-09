import type { ULID } from "ulid";
import type { AccountPlan } from "../../domain/monthly-cap";

// La suscripción la escribe `accounts`: aquí sólo se lee su plan, para el tope
// del mes (contracts.test.ts).
export interface IAccountPlans {
  /** `undefined` si la cuenta no tiene suscripción. */
  findPlan(accountId: ULID): Promise<AccountPlan | undefined>;
}
