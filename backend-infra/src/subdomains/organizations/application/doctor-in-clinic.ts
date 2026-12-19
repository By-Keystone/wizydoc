import type { ULID } from "ulid";
import type { AuthorizedRequest } from "../../../authorization/application/authorize-request.usecase";
import type { IOrganizationDirectory } from "../domain/repository/organization-directory.repository";

// Atender en una sede es tener una membership directa `DOCTOR` sobre ella: el
// rol heredado de la organización no basta, porque ser administrador no es
// atender (como el horario, docs/spec/onboarding-by-subdomain/spec.md).
export const attendsInClinic = (
  { directMembership }: Pick<AuthorizedRequest, "directMembership">,
  clinicId: ULID,
): boolean =>
  directMembership?.resourceType === "CLINIC" &&
  directMembership.resourceId === clinicId &&
  directMembership.role === "DOCTOR";

/**
 * Si es `ADMIN` de la organización de la sede: el dueño y el administrador
 * eligen sus especialidades; el médico invitado sólo a la sede las ve
 * (PRODUCT.md, «El administrador también atiende»).
 */
export const isAdminOfClinicOrganization = async (
  { memberships }: Pick<AuthorizedRequest, "memberships">,
  clinicId: ULID,
  directory: Pick<IOrganizationDirectory, "findClinics">,
): Promise<boolean> => {
  const [clinic] = await directory.findClinics([clinicId]);
  return (
    clinic !== undefined &&
    memberships.some(
      (membership) =>
        membership.resourceType === "ORGANIZATION" &&
        membership.resourceId === clinic.organizationId &&
        membership.role === "ADMIN",
    )
  );
};
