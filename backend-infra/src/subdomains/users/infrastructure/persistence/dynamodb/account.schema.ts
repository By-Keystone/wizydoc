import type { ULID } from "ulid";

import type { NoSortKey, AccountPk } from "../../../../../dynamodb/keys";

export const ACCOUNT_ITEM_TYPE = "ACCOUNT";

export interface AccountDynamoDBSchema {
  PK: AccountPk;
  SK: NoSortKey;
  ItemType: typeof ACCOUNT_ITEM_TYPE;
  Id: ULID;
  OwnerUserId: ULID;
}
