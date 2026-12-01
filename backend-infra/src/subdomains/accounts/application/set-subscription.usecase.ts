import type { ULID } from "ulid";
import { z } from "zod";
import { INVALID_REQUEST } from "../../../http/messages";
import type { ISubscriptions } from "../domain/repository/subscription.repository";
import {
  BETA_PLAN,
  createSubscription,
  type Plan,
  PLANS,
} from "../domain/subscription.entity";
import type { IAccountOwners } from "./ports/account-owners.port";

export const setSubscriptionInputSchema = z.object(
  {
    plan: z
      .enum(PLANS, { error: "Elige un plan." })
      .refine((plan) => plan === BETA_PLAN, {
        error: "Durante la beta, todas las cuentas empiezan en Gratis.",
      }),
  },
  { error: INVALID_REQUEST },
);

export type SetSubscriptionOutcome =
  | { kind: "saved"; plan: Plan }
  | { kind: "not-account-owner" };

export class SetSubscriptionUseCase {
  constructor(
    private readonly owners: IAccountOwners,
    private readonly subscriptions: ISubscriptions,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async execute(
    { id: userId, accountId }: { id: ULID; accountId: ULID },
    plan: Plan,
  ): Promise<SetSubscriptionOutcome> {
    if ((await this.owners.findOwnerUserId(accountId)) !== userId) {
      return { kind: "not-account-owner" };
    }

    const created = await this.subscriptions.createIfAbsent(
      createSubscription({ accountId, plan }, this.now()),
    );
    if (created) return { kind: "saved", plan };

    // La cuenta ya tenía plan: repetir el pedido no cambia nada, y cambiar de
    // plan queda fuera de esta spec. Se responde el plan que tiene, que en la
    // beta puede ser uno asignado a mano.
    const current = await this.subscriptions.findPlan(accountId);
    if (!current) throw new Error("El plan de la cuenta no se pudo leer.");
    return { kind: "saved", plan: current };
  }
}
