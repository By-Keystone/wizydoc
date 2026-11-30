import type { SignUpCode } from "../../../domain/sign-up-code.entity";
import { NO_SORT_KEY, signUpCodePk } from "../../../../../dynamodb/keys";
import { toEpochSeconds } from "../../../../../dynamodb/epoch-seconds";
import {
  SIGN_UP_CODE_ITEM_TYPE,
  type SignUpCodeDynamoDBSchema,
} from "./sign-up-code.schema";

export const fromSignUpCodeToDynamo = (
  signUpCode: SignUpCode,
): SignUpCodeDynamoDBSchema => ({
  PK: signUpCodePk(signUpCode.email),
  SK: NO_SORT_KEY,
  ItemType: SIGN_UP_CODE_ITEM_TYPE,
  CodeHash: signUpCode.codeHash,
  Attempts: signUpCode.attempts,
  DeleteAfter: toEpochSeconds(signUpCode.expiresAt),
});
