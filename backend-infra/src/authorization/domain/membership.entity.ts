import type { ULID } from "ulid";

export const MEMBERSHIP_ROLES = ["ADMIN", "DOCTOR", "USER"] as const;
export type MembershipRole = (typeof MEMBERSHIP_ROLES)[number];

/**
 * El orden de los roles: en una sede vale el más alto entre el directo y el
 * heredado de su organización. Lo usan la policy y la lista de memberships.
 */
export const ROLE_RANK: Record<MembershipRole, number> = {
  ADMIN: 100,
  DOCTOR: 50,
  USER: 10,
};

export const MEMBERSHIP_RESOURCE_TYPES = ["ORGANIZATION", "CLINIC"] as const;
export type MembershipResourceType = (typeof MEMBERSHIP_RESOURCE_TYPES)[number];

export interface Membership {
  resourceId: ULID;
  resourceType: MembershipResourceType;
  accountId: ULID;
  role: MembershipRole;
}
