import type { ULID } from "ulid";
import type { IBookingDirectory } from "./ports/booking-directory.port";
import type { IOrganizationClinics } from "./ports/organization-clinics.port";

/** De dónde son los pacientes: una sede o una organización. */
export type PatientScopeRequest =
  | { kind: "CLINIC"; clinicId: ULID }
  | { kind: "ORGANIZATION"; organizationId: ULID };

/** La organización y las sedes cuyas citas cuentan. */
export interface ResolvedScope {
  organizationId: ULID;
  clinicIds: ULID[];
}

export interface PatientScopeDependencies {
  directory: Pick<IBookingDirectory, "findClinic">;
  organizationClinics: IOrganizationClinics;
}

/**
 * El alcance de una página de pacientes (docs/spec/patient-records): la sede
 * con su organización, o las sedes de la organización. La cuenta es la de la
 * membership; una sede de otra cuenta no tiene alcance.
 */
export const resolvePatientScope = async (
  { directory, organizationClinics }: PatientScopeDependencies,
  accountId: ULID,
  scope: PatientScopeRequest,
): Promise<ResolvedScope | undefined> => {
  if (scope.kind === "ORGANIZATION") {
    const clinicIds = await organizationClinics.findClinicIds(
      accountId,
      scope.organizationId,
    );
    return { organizationId: scope.organizationId, clinicIds };
  }
  const clinic = await directory.findClinic(scope.clinicId);
  if (!clinic || clinic.accountId !== accountId) return undefined;
  return { organizationId: clinic.organizationId, clinicIds: [clinic.id] };
};

/**
 * El alcance según el recurso del camino; la policy ya comprobó que es un
 * ULID y que quien pide es miembro.
 */
export const scopeOfResource = (
  resourceType: "CLINIC" | "ORGANIZATION",
  resourceId: ULID,
): PatientScopeRequest =>
  resourceType === "CLINIC"
    ? { kind: "CLINIC", clinicId: resourceId }
    : { kind: "ORGANIZATION", organizationId: resourceId };
