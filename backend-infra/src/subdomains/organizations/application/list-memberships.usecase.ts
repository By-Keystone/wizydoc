import type { ULID } from "ulid";
import type {
  Membership,
  MembershipRole,
} from "../../../authorization/domain/membership.entity";
import type {
  ClinicSummary,
  IOrganizationDirectory,
} from "../domain/repository/organization-directory.repository";

// La misma regla de la policy: en una sede vale el rol más alto entre el
// directo y el heredado de su organización.
const ROLE_RANK: Record<MembershipRole, number> = {
  ADMIN: 100,
  DOCTOR: 50,
  USER: 10,
};

export interface ClinicAccess extends ClinicSummary {
  role: MembershipRole;
  accessVia: "DIRECT" | "INHERITED_FROM_ORG";
  /** Atiende en la sede: tiene ahí una membership directa `DOCTOR`. */
  attends: boolean;
}

export interface OrganizationAccess {
  id: ULID;
  name: string;
  /** `null` si es miembro sólo de alguna de sus sedes. */
  role: MembershipRole | null;
  clinics: ClinicAccess[];
}

const byName = <T extends { name: string }>(a: T, b: T): number =>
  a.name.localeCompare(b.name, "es", { sensitivity: "base" });

/**
 * Dónde puede entrar la persona (docs/spec/workspace-selection/spec.md). Las
 * memberships son las que la policy ya leyó de su partición; aquí sólo se
 * resuelven nombres y sedes.
 */
export class ListMembershipsUseCase {
  constructor(private readonly directory: IOrganizationDirectory) {}

  async execute(memberships: Membership[]): Promise<OrganizationAccess[]> {
    const organizationRoles = new Map<ULID, MembershipRole>();
    const clinicRoles = new Map<ULID, MembershipRole>();
    for (const { resourceId, resourceType, role } of memberships) {
      const roles =
        resourceType === "ORGANIZATION" ? organizationRoles : clinicRoles;
      roles.set(resourceId, role);
    }

    const organizations = await this.directory.findWithClinics([
      ...organizationRoles.keys(),
    ]);
    const clinicIdsInOrganizations = new Set(
      organizations.flatMap(({ clinics }) => clinics.map(({ id }) => id)),
    );
    const looseClinics = await this.directory.findClinics(
      [...clinicRoles.keys()].filter((id) => !clinicIdsInOrganizations.has(id)),
    );

    const access = (
      clinic: ClinicSummary,
      inheritedRole: MembershipRole | undefined,
    ): ClinicAccess => {
      const directRole = clinicRoles.get(clinic.id);
      const isInherited =
        inheritedRole !== undefined &&
        (directRole === undefined ||
          ROLE_RANK[inheritedRole] > ROLE_RANK[directRole]);
      return {
        id: clinic.id,
        name: clinic.name,
        address: clinic.address,
        role: isInherited ? inheritedRole : (directRole as MembershipRole),
        accessVia: isInherited ? "INHERITED_FROM_ORG" : "DIRECT",
        attends: directRole === "DOCTOR",
      };
    };

    const result: OrganizationAccess[] = organizations.map(
      ({ id, name, clinics }) => {
        const role = organizationRoles.get(id) ?? null;
        return {
          id,
          name,
          role,
          clinics: clinics.map((clinic) => access(clinic, role ?? undefined)),
        };
      },
    );

    // Las sedes de quien es miembro sólo de ellas, con su organización sin rol.
    const looseByOrganization = new Map<ULID, ClinicSummary[]>();
    for (const clinic of looseClinics) {
      const clinics = looseByOrganization.get(clinic.organizationId) ?? [];
      clinics.push(clinic);
      looseByOrganization.set(clinic.organizationId, clinics);
    }
    const names = await this.directory.findOrganizationNames([
      ...looseByOrganization.keys(),
    ]);
    for (const { id, name } of names) {
      result.push({
        id,
        name,
        role: null,
        clinics: (looseByOrganization.get(id) ?? []).map((clinic) =>
          access(clinic, undefined),
        ),
      });
    }

    return result
      .map((organization) => ({
        ...organization,
        clinics: [...organization.clinics].sort(byName),
      }))
      .sort(byName);
  }
}
