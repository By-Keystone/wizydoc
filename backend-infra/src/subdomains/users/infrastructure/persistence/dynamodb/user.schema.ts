import type { ULID } from "ulid";
import type { EmailVO } from "../../../domain/value-objects/email.vo";
import type { PersonNameVO } from "../../../domain/value-objects/person-name.vo";
import type { PhoneVO } from "../../../domain/value-objects/phone.vo";
import type { TreatmentVO } from "../../../domain/value-objects/treatment.vo";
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
  CognitoSub?: string;
  // «Tus datos»: los guarda PUT /api/users/me, después del registro.
  GivenName?: PersonNameVO;
  FamilyName?: PersonNameVO;
  Phone?: PhoneVO;
  Treatment?: TreatmentVO | null;
  // Cuándo terminó el onboarding: el único dato del onboarding que se guarda.
  // Lo lee la policy (`authorization`).
  OnboardingCompletedAt?: string;
}
