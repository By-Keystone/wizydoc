import type { User } from "../../../domain/user.entity";
import {
  NO_SORT_KEY,
  userCognitoGsi2Pk,
  userEmailGsi1Pk,
  userPk,
} from "../../../../../dynamodb/keys";
import { USER_ITEM_TYPE, type UsersDynamoDBSchema } from "./user.schema";

export const fromDomainToDynamo = (user: User): UsersDynamoDBSchema => {
  return {
    PK: userPk(user.id),
    SK: NO_SORT_KEY,
    ItemType: USER_ITEM_TYPE,
    GSI1PK: userEmailGsi1Pk(user.email),
    GSI1SK: NO_SORT_KEY,
    ...(user.cognitoSub
      ? { GSI2PK: userCognitoGsi2Pk(user.cognitoSub), GSI2SK: NO_SORT_KEY }
      : {}),
    Id: user.id,
    Confirmed: user.confirmed,
    Email: user.email,
    AccountId: user.accountId,
    OnboardingStep: user.onboardingStep,
    CognitoSub: user.cognitoSub,
  };
};
