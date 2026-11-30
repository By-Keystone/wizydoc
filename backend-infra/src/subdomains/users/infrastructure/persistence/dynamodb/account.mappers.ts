import type { Account } from "../../../domain/account.entity";
import { NO_SORT_KEY, accountPk } from "../../../../../dynamodb/keys";
import {
  ACCOUNT_ITEM_TYPE,
  type AccountDynamoDBSchema,
} from "./account.schema";

export const fromAccountToDynamo = (
  account: Account,
): AccountDynamoDBSchema => ({
  PK: accountPk(account.id),
  SK: NO_SORT_KEY,
  ItemType: ACCOUNT_ITEM_TYPE,
  Id: account.id,
  OwnerUserId: account.ownerUserId,
});
