import type { SessionUser } from "../../../domain/session-user.entity";
import type { SessionUserDynamoDBSchema } from "./session-user.schema";

export const fromDynamoToSessionUser = ({
  Id,
  Email,
  Confirmed,
  AccountId,
  OnboardingStep,
  CognitoSub,
}: Omit<SessionUserDynamoDBSchema, "ItemType">): SessionUser => ({
  id: Id,
  email: Email,
  confirmed: Confirmed,
  accountId: AccountId,
  onboardingStep: OnboardingStep,
  cognitoSub: CognitoSub,
});
