import type { TermsAcceptanceSk, UserPk } from "../../../../../dynamodb/keys";

export const TERMS_ACCEPTANCE_ITEM_TYPE = "TERMS_ACCEPTANCE";

export interface TermsAcceptanceDynamoDBSchema {
  PK: UserPk;
  SK: TermsAcceptanceSk;
  ItemType: typeof TERMS_ACCEPTANCE_ITEM_TYPE;
  Email: string;
  TermsVersion: string;
  PrivacyPolicyVersion: string;
  CheckboxTextVersion: string;
  AcceptedAt: string;
  IpAddress?: string;
  UserAgent?: string;
  Source: string;
}
