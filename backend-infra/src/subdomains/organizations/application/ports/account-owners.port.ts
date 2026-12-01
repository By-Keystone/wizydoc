import type { ULID } from "ulid";

// El ítem de la cuenta lo crea `users` al confirmar el registro;
// `organizations` sólo lee de quién es (AGENTS.md, «Estructura»).
export interface IAccountOwners {
  findOwnerUserId(accountId: ULID): Promise<ULID | undefined>;
}
