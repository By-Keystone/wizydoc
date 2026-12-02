import type { Membership } from "../../../authorization/domain/membership.entity";
import type {
  IOrganizationDirectory,
  OrganizationWithClinics,
} from "../domain/repository/organization-directory.repository";

export class ListOrganizationsUseCase {
  constructor(private readonly directory: IOrganizationDirectory) {}

  // Las memberships son las que la policy ya leyó de la partición del usuario:
  // de ahí salen sus organizaciones, sin volver a leerla.
  async execute(memberships: Membership[]): Promise<OrganizationWithClinics[]> {
    const organizationIds = [
      ...new Set(
        memberships
          .filter(({ resourceType }) => resourceType === "ORGANIZATION")
          .map(({ resourceId }) => resourceId),
      ),
    ];
    if (organizationIds.length === 0) return [];
    return this.directory.findWithClinics(organizationIds);
  }
}
