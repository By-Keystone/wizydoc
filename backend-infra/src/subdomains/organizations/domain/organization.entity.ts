import { type ULID, ulid } from "ulid";

export interface Organization {
  id: ULID;
  accountId: ULID;
  name: string;
}

export interface Clinic {
  id: ULID;
  accountId: ULID;
  organizationId: ULID;
  name: string;
  address: string;
}

export type MembershipRole = "ADMIN" | "DOCTOR" | "USER";
export type MembershipResourceType = "ORGANIZATION" | "CLINIC";

export interface NewMembership {
  userId: ULID;
  resourceId: ULID;
  resourceType: MembershipResourceType;
  accountId: ULID;
  role: MembershipRole;
  specialties?: string[];
}

/** Lo que crea «Tu consultorio»: la organización con su primera sede. */
export interface OwnerOrganization {
  organization: Organization;
  clinic: Clinic;
  memberships: [NewMembership, NewMembership];
}

export interface CreateOwnerOrganizationInput {
  ownerUserId: ULID;
  accountId: ULID;
  name: string;
  address: string;
  specialty: string;
}

// El médico independiente no ve «organización» ni «sede»: escribe el nombre
// de su consultorio y las dos llevan ese nombre (PRD, sección 4.4). Queda como
// administrador de la organización y como médico de la sede, con su
// especialidad, para aparecer en el booking en cuanto tenga horario.
export const createOwnerOrganization = (
  {
    ownerUserId,
    accountId,
    name,
    address,
    specialty,
  }: CreateOwnerOrganizationInput,
  now = new Date(),
): OwnerOrganization => {
  const organization = { id: ulid(now.getTime()), accountId, name };
  const clinic = {
    id: ulid(now.getTime()),
    accountId,
    organizationId: organization.id,
    name,
    address,
  };
  return {
    organization,
    clinic,
    memberships: [
      {
        userId: ownerUserId,
        resourceId: organization.id,
        resourceType: "ORGANIZATION",
        accountId,
        role: "ADMIN",
      },
      {
        userId: ownerUserId,
        resourceId: clinic.id,
        resourceType: "CLINIC",
        accountId,
        role: "DOCTOR",
        specialties: [specialty],
      },
    ],
  };
};

/** Lo que crea «Crear organización»: la organización vacía y su `ADMIN`. */
export interface AccountOrganization {
  organization: Organization;
  membership: NewMembership;
}

export interface CreateAccountOrganizationInput {
  creatorUserId: ULID;
  accountId: ULID;
  name: string;
}

// Sin sedes: se crean aparte y las limita el plan
// (docs/spec/workspace-selection/spec.md).
export const createAccountOrganization = (
  { creatorUserId, accountId, name }: CreateAccountOrganizationInput,
  now = new Date(),
): AccountOrganization => {
  const organization = { id: ulid(now.getTime()), accountId, name };
  return {
    organization,
    membership: {
      userId: creatorUserId,
      resourceId: organization.id,
      resourceType: "ORGANIZATION",
      accountId,
      role: "ADMIN",
    },
  };
};
