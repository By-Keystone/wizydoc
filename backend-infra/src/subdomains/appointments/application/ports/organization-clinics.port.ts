import type { ULID } from "ulid";

// Las sedes las escribe `organizations`: aquí sólo se leen sus ids, para el
// alcance de los pacientes de una organización (contracts.test.ts).
export interface IOrganizationClinics {
  findClinicIds(accountId: ULID, organizationId: ULID): Promise<ULID[]>;
}
