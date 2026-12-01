import type { ULID } from "ulid";

export interface ClinicSummary {
  id: ULID;
  name: string;
  address: string;
}

export interface OrganizationWithClinics {
  id: ULID;
  name: string;
  clinics: ClinicSummary[];
}

export interface IOrganizationDirectory {
  // Las que existen, en el orden pedido: un id sin organización se omite.
  findWithClinics(organizationIds: ULID[]): Promise<OrganizationWithClinics[]>;
}
