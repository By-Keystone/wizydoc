import type { ULID } from "ulid";
import type { AuthorizedRequest } from "../../../authorization/application/authorize-request.usecase";
import type { IDoctorSpecialties } from "../domain/repository/doctor-specialties.repository";
import type { IOrganizationDirectory } from "../domain/repository/organization-directory.repository";
import {
  attendsInClinic,
  isAdminOfClinicOrganization,
} from "./doctor-in-clinic";

export type GetMySpecialtiesResult =
  | { kind: "found"; specialties: string[]; canEdit: boolean }
  | { kind: "not-doctor" };

/** Las especialidades del usuario en la sede (docs/spec/doctor-specialties). */
export class GetMySpecialtiesUseCase {
  constructor(
    private readonly specialties: Pick<IDoctorSpecialties, "find">,
    private readonly directory: Pick<IOrganizationDirectory, "findClinics">,
  ) {}

  async execute(
    request: Pick<
      AuthorizedRequest,
      "user" | "directMembership" | "memberships"
    >,
    clinicId: ULID,
  ): Promise<GetMySpecialtiesResult> {
    if (!attendsInClinic(request, clinicId)) return { kind: "not-doctor" };
    const [specialties, canEdit] = await Promise.all([
      this.specialties.find(request.user.id, clinicId),
      isAdminOfClinicOrganization(request, clinicId, this.directory),
    ]);
    if (!specialties) return { kind: "not-doctor" };
    return { kind: "found", specialties, canEdit };
  }
}
