import type { SessionUser } from "../../../domain/session-user.entity";
import type { SessionUserDynamoDBSchema } from "./session-user.schema";

export const fromDynamoToSessionUser = ({
  Id,
  Email,
  Confirmed,
  AccountId,
  OnboardingCompletedAt,
  CognitoSub,
}: Omit<SessionUserDynamoDBSchema, "ItemType">): SessionUser => ({
  id: Id,
  email: Email,
  confirmed: Confirmed,
  accountId: AccountId,
  onboardingCompleted: OnboardingCompletedAt !== undefined,
  cognitoSub: CognitoSub,
});
