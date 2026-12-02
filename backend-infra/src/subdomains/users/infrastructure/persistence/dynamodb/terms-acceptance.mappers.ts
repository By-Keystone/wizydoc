import type { TermsAcceptance } from "../../../domain/terms-acceptance.entity";
import { termsAcceptanceSk, userPk } from "../../../../../dynamodb/keys";
import {
  TERMS_ACCEPTANCE_ITEM_TYPE,
  type TermsAcceptanceDynamoDBSchema,
} from "./terms-acceptance.schema";

export const fromTermsAcceptanceToDynamo = (
  termsAcceptance: TermsAcceptance,
): TermsAcceptanceDynamoDBSchema => ({
  PK: userPk(termsAcceptance.userId),
  SK: termsAcceptanceSk(termsAcceptance.acceptedAt),
  ItemType: TERMS_ACCEPTANCE_ITEM_TYPE,
  Email: termsAcceptance.email,
  TermsVersion: termsAcceptance.termsVersion,
  PrivacyPolicyVersion: termsAcceptance.privacyPolicyVersion,
  CheckboxTextVersion: termsAcceptance.checkboxTextVersion,
  AcceptedAt: termsAcceptance.acceptedAt.toISOString(),
  IpAddress: termsAcceptance.ipAddress,
  UserAgent: termsAcceptance.userAgent,
  Source: termsAcceptance.source,
});
