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

/** Una sede con la organización a la que pertenece. */
export interface ClinicInOrganization extends ClinicSummary {
  organizationId: ULID;
}

export interface OrganizationName {
  id: ULID;
  name: string;
}

export interface IOrganizationDirectory {
  // Las que existen, en el orden pedido: un id sin organización se omite.
  findWithClinics(organizationIds: ULID[]): Promise<OrganizationWithClinics[]>;
  // Las sedes sueltas de quien es miembro sólo de ellas; un id sin sede se omite.
  findClinics(clinicIds: ULID[]): Promise<ClinicInOrganization[]>;
  // Sólo el nombre, para las organizaciones de esas sedes sueltas.
  findOrganizationNames(organizationIds: ULID[]): Promise<OrganizationName[]>;
  // Si la cuenta ya tiene alguna organización.
  hasOrganizations(accountId: ULID): Promise<boolean>;
  // Los ids de las sedes de la organización.
  findClinicIds(organizationId: ULID): Promise<ULID[]>;
  // Quienes atienden en la sede: membership directa `DOCTOR`.
  findDirectDoctorIds(clinicId: ULID): Promise<ULID[]>;
}
