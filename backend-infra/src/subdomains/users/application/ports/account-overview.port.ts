import type { ULID } from "ulid";

// Lo que GET /api/me necesita de la cuenta del usuario. El plan lo escribe
// `accounts`; `users` lo lee con su propio esquema (AGENTS.md, «Estructura»).
export interface AccountOverview {
  ownerUserId: ULID;
  hasPlan: boolean;
}

export interface IAccountOverviews {
  findByAccountId(accountId: ULID): Promise<AccountOverview | undefined>;
}
