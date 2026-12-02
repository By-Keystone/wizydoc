import type { ULID } from "ulid";

// La sede no es de `authorization`: la policy sólo necesita saber de qué organización
// es, para heredar el rol. Es un puerto y no un repositorio para no importar el
// módulo dueño de la sede.
export interface IClinicOrganizations {
  findOrganizationId(clinicId: ULID): Promise<ULID | undefined>;
}
