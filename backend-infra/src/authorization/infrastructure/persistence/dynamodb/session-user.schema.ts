import type { ULID } from "ulid";

// Sólo lo que la sesión lee del ítem del usuario. El ítem completo lo declara
// `users`, que lo escribe; test/authorization/contracts.test.ts lee con este esquema un
// usuario escrito por `users`.
export const USER_ITEM_TYPE = "USER";

export interface SessionUserDynamoDBSchema {
  ItemType: typeof USER_ITEM_TYPE;
  Id: ULID;
  Email: string;
  Confirmed: boolean;
  AccountId: ULID;
  OnboardingCompletedAt?: string;
  CognitoSub?: string;
}
