import type { MembershipRole } from "@/lib/utils";

export interface OrganizationMembership {
  // Opcional: `backend-infra` no lo devuelve y el panel no lo usa
  // (D-2 de docs/features/panel-guard/plan.md).
  membershipId?: string;
  resourceId: string;
  resourceName: string;
  resourceType: "ORGANIZATION";
  role: MembershipRole;
}

export interface ClinicMembership {
  membershipId: string | null;
  resourceId: string;
  resourceName: string;
  resourceType: "CLINIC";
  parentOrganization: {
    resourceId: string;
    name: string;
  };
  role: MembershipRole;
  accessVia: "DIRECT" | "INHERITED_FROM_ORG";
  doctorProfileId: string | null;
}

export type UserMembership = OrganizationMembership | ClinicMembership;
