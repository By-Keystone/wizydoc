import type { SignUpVerificationToken } from "../../../domain/sign-up-verification-token.entity";
import {
  NO_SORT_KEY,
  signUpVerificationTokenPk,
} from "../../../../../dynamodb/keys";
import { toEpochSeconds } from "../../../../../dynamodb/epoch-seconds";
import {
  SIGN_UP_VERIFICATION_ITEM_TYPE,
  type SignUpVerificationTokenDynamoDBSchema,
} from "./sign-up-verification-token.schema";

export const fromSignUpVerificationTokenToDynamo = (
  verificationToken: SignUpVerificationToken,
): SignUpVerificationTokenDynamoDBSchema => ({
  PK: signUpVerificationTokenPk(verificationToken.tokenHash),
  SK: NO_SORT_KEY,
  ItemType: SIGN_UP_VERIFICATION_ITEM_TYPE,
  Email: verificationToken.email,
  DeleteAfter: toEpochSeconds(verificationToken.expiresAt),
});
