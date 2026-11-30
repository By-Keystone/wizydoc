import type { NoSortKey, SignUpCodePk } from "../../../../../dynamodb/keys";

export const SIGN_UP_CODE_ITEM_TYPE = "SIGN_UP_CODE";

export interface SignUpCodeDynamoDBSchema {
  PK: SignUpCodePk;
  SK: NoSortKey;
  ItemType: typeof SIGN_UP_CODE_ITEM_TYPE;
  CodeHash: string;
  Attempts: number;
  DeleteAfter: number;
}
