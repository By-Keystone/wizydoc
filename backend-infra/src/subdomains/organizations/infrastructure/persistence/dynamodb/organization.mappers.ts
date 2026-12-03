import {
  accountPk,
  clinicPk,
  memberGsi1Sk,
  membershipSk,
  NO_SORT_KEY,
  organizationNamePk,
  organizationPk,
  userPk,
} from "../../../../../dynamodb/keys";
import type {
  Clinic,
  NewMembership,
  Organization,
} from "../../../domain/organization.entity";
import { normalizeOrganizationName } from "../../../domain/organization-name";
import {
  CLINIC_ITEM_TYPE,
  type ClinicDynamoDBSchema,
  MEMBERSHIP_ITEM_TYPE,
  type MembershipDynamoDBSchema,
  ORGANIZATION_ITEM_TYPE,
  ORGANIZATION_NAME_ITEM_TYPE,
  type OrganizationDynamoDBSchema,
  type OrganizationNameDynamoDBSchema,
} from "./organization.schema";

export const fromOrganizationToDynamo = ({
  id,
  accountId,
  name,
}: Organization): OrganizationDynamoDBSchema => ({
  PK: organizationPk(id),
  SK: NO_SORT_KEY,
  ItemType: ORGANIZATION_ITEM_TYPE,
  Id: id,
  AccountId: accountId,
  Name: name,
  GSI1PK: accountPk(accountId),
  GSI1SK: organizationPk(id),
});

export const fromOrganizationNameToDynamo = ({
  id,
  accountId,
  name,
}: Organization): OrganizationNameDynamoDBSchema => ({
  PK: organizationNamePk(accountId, normalizeOrganizationName(name)),
  SK: NO_SORT_KEY,
  ItemType: ORGANIZATION_NAME_ITEM_TYPE,
  AccountId: accountId,
  OrganizationId: id,
  Name: name,
});

export const fromClinicToDynamo = ({
  id,
  accountId,
  organizationId,
  name,
  address,
}: Clinic): ClinicDynamoDBSchema => ({
  PK: clinicPk(id),
  SK: NO_SORT_KEY,
  ItemType: CLINIC_ITEM_TYPE,
  Id: id,
  AccountId: accountId,
  OrganizationId: organizationId,
  Name: name,
  Address: address,
  GSI1PK: organizationPk(organizationId),
  GSI1SK: clinicPk(id),
  GSI2PK: accountPk(accountId),
  GSI2SK: clinicPk(id),
});

export const fromMembershipToDynamo = ({
  userId,
  resourceId,
  resourceType,
  accountId,
  role,
  specialties,
}: NewMembership): MembershipDynamoDBSchema => ({
  PK: userPk(userId),
  SK: membershipSk(resourceId),
  ItemType: MEMBERSHIP_ITEM_TYPE,
  UserId: userId,
  ResourceId: resourceId,
  ResourceType: resourceType,
  AccountId: accountId,
  Role: role,
  ...(specialties ? { Specialties: specialties } : {}),
  GSI1PK:
    resourceType === "ORGANIZATION"
      ? organizationPk(resourceId)
      : clinicPk(resourceId),
  GSI1SK: memberGsi1Sk(userId),
});
