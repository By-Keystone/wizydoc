import type { ULID } from "ulid";
import type { OnboardingStep } from "../../../domain/user.entity";
import type { EmailVO } from "../../../domain/value-objects/email.vo";
import type {
  NoSortKey,
  UserCognitoGsi2Pk,
  UserEmailGsi1Pk,
  UserPk,
} from "../../../../../dynamodb/keys";

export const USER_ITEM_TYPE = "USER";

export interface UsersDynamoDBSchema {
  PK: UserPk;
  SK: NoSortKey;
  ItemType: typeof USER_ITEM_TYPE;
  GSI1PK: UserEmailGsi1Pk;
  GSI1SK: NoSortKey;
  GSI2PK?: UserCognitoGsi2Pk;
  GSI2SK?: NoSortKey;
  Id: ULID;
  Email: EmailVO;
  Confirmed: boolean;
  AccountId: ULID;
  OnboardingStep: OnboardingStep;
  CognitoSub?: string;
}
