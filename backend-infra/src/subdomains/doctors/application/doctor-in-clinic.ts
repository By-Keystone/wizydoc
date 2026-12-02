import type { AuthorizedRequest } from "../../../authorization/application/authorize-request.usecase";

// Guardar o ver el horario de una sede exige atender ahí: una membership
// directa DOCTOR sobre la sede. El rol que se hereda de la organización no
// basta, porque ser administrador no es atender
// (docs/spec/onboarding-by-subdomain/spec.md).
export const attendsInClinic = ({
  directMembership,
}: Pick<AuthorizedRequest, "directMembership">): boolean =>
  directMembership?.resourceType === "CLINIC" &&
  directMembership.role === "DOCTOR";
