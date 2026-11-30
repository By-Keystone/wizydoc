import type {
  NoSortKey,
  SignUpVerificationTokenPk,
} from "../../../../../dynamodb/keys";

export const SIGN_UP_VERIFICATION_ITEM_TYPE = "SIGN_UP_VERIFICATION";

export interface SignUpVerificationTokenDynamoDBSchema {
  PK: SignUpVerificationTokenPk;
  SK: NoSortKey;
  ItemType: typeof SIGN_UP_VERIFICATION_ITEM_TYPE;
  Email: string;
  DeleteAfter: number;
}
