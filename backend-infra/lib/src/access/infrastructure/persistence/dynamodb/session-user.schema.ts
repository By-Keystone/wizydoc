import type { ULID } from "ulid";
import type { OnboardingStep } from "../../../domain/session-user.entity";

// Sólo lo que la sesión lee del ítem del usuario. El ítem completo lo declara
// `users`, que lo escribe; test/access/contracts.test.ts lee con este esquema un
// usuario escrito por `users`.
export const USER_ITEM_TYPE = "USER";

export interface SessionUserDynamoDBSchema {
  ItemType: typeof USER_ITEM_TYPE;
  Id: ULID;
  Email: string;
  Confirmed: boolean;
  AccountId: ULID;
  OnboardingStep: OnboardingStep;
  CognitoSub?: string;
}

export const userPk = (id: string): `USER#${string}` => `USER#${id}`;
export const cognitoGsi2pk = (sub: string): `COGNITO#${string}` =>
  `COGNITO#${sub}`;
