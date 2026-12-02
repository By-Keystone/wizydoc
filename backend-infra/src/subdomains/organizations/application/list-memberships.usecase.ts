import type { ULID } from "ulid";
import {
  type Membership,
  type MembershipRole,
  ROLE_RANK,
} from "../../../authorization/domain/membership.entity";
import type {
  ClinicSummary,
  IOrganizationDirectory,
} from "../domain/repository/organization-directory.repository";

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

  async execute(
    { accountId }: { accountId: ULID },
    memberships: Membership[],
  ): Promise<OrganizationAccess[]> {
    // Sólo las de la cuenta de la sesión: hoy no hay memberships en otra
    // cuenta, pero esta ruta no debe mostrar sedes de otro consultorio.
    const organizationRoles = new Map<ULID, MembershipRole>();
    const clinicRoles = new Map<ULID, MembershipRole>();
    for (const membership of memberships) {
      if (membership.accountId !== accountId) continue;
      const roles =
        membership.resourceType === "ORGANIZATION"
          ? organizationRoles
          : clinicRoles;
      roles.set(membership.resourceId, membership.role);
    }

    // Las sedes directas se leen todas, a la vez que las organizaciones: una
    // sede recién creada puede no salir todavía del índice de su organización
    // y no debe quedar suelta si la persona es miembro de esa organización.
    const [organizations, directClinics] = await Promise.all([
      this.directory.findWithClinics([...organizationRoles.keys()]),
      this.directory.findClinics([...clinicRoles.keys()]),
    ]);

    const inherited = (
      clinic: ClinicSummary,
      organizationRole: MembershipRole,
    ): ClinicAccess => {
      const directRole = clinicRoles.get(clinic.id);
      const isDirectHigher =
        directRole !== undefined &&
        ROLE_RANK[directRole] >= ROLE_RANK[organizationRole];
      return {
        id: clinic.id,
        name: clinic.name,
        address: clinic.address,
        role: isDirectHigher ? directRole : organizationRole,
        accessVia: isDirectHigher ? "DIRECT" : "INHERITED_FROM_ORG",
        attends: directRole === "DOCTOR",
      };
    };

    const result = new Map<ULID, OrganizationAccess>();
    for (const { id, name, clinics } of organizations) {
      const role = organizationRoles.get(id);
      if (!role) continue;
      result.set(id, {
        id,
        name,
        role,
        clinics: clinics.map((clinic) => inherited(clinic, role)),
      });
    }

    const looseClinics: ClinicAccess[] = [];
    const looseOrganizationOf = new Map<ULID, ULID>();
    for (const clinic of directClinics) {
      const role = clinicRoles.get(clinic.id);
      const organization = result.get(clinic.organizationId);
      if (!role) continue;
      if (organization?.role) {
        // De su organización, aunque el índice todavía no la devuelva.
        if (!organization.clinics.some(({ id }) => id === clinic.id)) {
          organization.clinics.push(inherited(clinic, organization.role));
        }
        continue;
      }
      looseClinics.push({
        id: clinic.id,
        name: clinic.name,
        address: clinic.address,
        role,
        accessVia: "DIRECT",
        attends: role === "DOCTOR",
      });
      looseOrganizationOf.set(clinic.id, clinic.organizationId);
    }

    // Las sedes de quien es miembro sólo de ellas, con su organización sin rol.
    const looseOrganizationIds = [...new Set(looseOrganizationOf.values())];
    const names =
      await this.directory.findOrganizationNames(looseOrganizationIds);
    for (const { id, name } of names) {
      result.set(id, {
        id,
        name,
        role: null,
        clinics: looseClinics.filter(
          (clinic) => looseOrganizationOf.get(clinic.id) === id,
        ),
      });
    }

    return [...result.values()]
      .map((organization) => ({
        ...organization,
        clinics: [...organization.clinics].sort(byName),
      }))
      .sort(byName);
  }
}
