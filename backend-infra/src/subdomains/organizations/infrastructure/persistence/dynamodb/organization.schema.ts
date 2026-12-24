import type { ULID } from "ulid";
import type {
  AccountPk,
  ClinicPk,
  MemberGsi1Sk,
  MembershipSk,
  NoSortKey,
  OrganizationNamePk,
  OrganizationPk,
  UserPk,
} from "../../../../../dynamodb/keys";
import type {
  MembershipResourceType,
  MembershipRole,
} from "../../../domain/organization.entity";

export const ORGANIZATION_ITEM_TYPE = "ORGANIZATION";
export const CLINIC_ITEM_TYPE = "CLINIC";
export const MEMBERSHIP_ITEM_TYPE = "MEMBERSHIP";
export const ORGANIZATION_NAME_ITEM_TYPE = "ORGANIZATION_NAME";

export interface OrganizationDynamoDBSchema {
  PK: OrganizationPk;
  SK: NoSortKey;
  ItemType: typeof ORGANIZATION_ITEM_TYPE;
  Id: ULID;
  AccountId: ULID;
  Name: string;
  // GSI1: las organizaciones de una cuenta.
  GSI1PK: AccountPk;
  GSI1SK: OrganizationPk;
}

// Su existencia es la regla del nombre único en la cuenta.
export interface OrganizationNameDynamoDBSchema {
  PK: OrganizationNamePk;
  SK: NoSortKey;
  ItemType: typeof ORGANIZATION_NAME_ITEM_TYPE;
  AccountId: ULID;
  OrganizationId: ULID;
  Name: string;
}

export interface ClinicDynamoDBSchema {
  PK: ClinicPk;
  SK: NoSortKey;
  ItemType: typeof CLINIC_ITEM_TYPE;
  Id: ULID;
  AccountId: ULID;
  OrganizationId: ULID;
  Name: string;
  Address: string;
  /** El «WhatsApp o teléfono para pacientes», con +51 (clinic-patient-contact). */
  Phone?: string;
  // GSI1: las sedes de una organización. GSI2: las sedes de una cuenta.
  GSI1PK: OrganizationPk;
  GSI1SK: ClinicPk;
  GSI2PK: AccountPk;
  GSI2SK: ClinicPk;
}

// En la partición del usuario, para que la sesión la lea junto a él.
export interface MembershipDynamoDBSchema {
  PK: UserPk;
  SK: MembershipSk;
  ItemType: typeof MEMBERSHIP_ITEM_TYPE;
  UserId: ULID;
  ResourceId: ULID;
  ResourceType: MembershipResourceType;
  AccountId: ULID;
  Role: MembershipRole;
  Specialties?: string[];
  // GSI1: los miembros de una organización o de una sede.
  GSI1PK: OrganizationPk | ClinicPk;
  GSI1SK: MemberGsi1Sk;
}
