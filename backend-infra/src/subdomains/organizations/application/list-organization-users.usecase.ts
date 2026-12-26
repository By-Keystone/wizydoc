import type { ULID } from "ulid";
import type { MembershipRole } from "../domain/organization.entity";
import type {
  IOrganizationMembers,
  Member,
} from "../domain/repository/organization-members.repository";
import type { IOrganizationDirectory } from "../domain/repository/organization-directory.repository";

export interface OrganizationUserAccess {
  clinicId: ULID | null;
  clinicName: string | null;
  role: MembershipRole;
}

export interface OrganizationUser {
  name: string;
  lastName: string;
  email: string;
  phone: string;
  invitationStatus: "pending" | null;
  accesses: OrganizationUserAccess[];
}

const byAccess = (a: OrganizationUserAccess, b: OrganizationUserAccess) =>
  Number(a.clinicId !== null) - Number(b.clinicId !== null) ||
  (a.clinicName ?? "").localeCompare(b.clinicName ?? "", "es");

/**
 * Cada persona de la organización una vez, con sus accesos a la organización y
 * a sus sedes, como `GET /organization/:id/users` de Railway
 * (docs/spec/user-invitations).
 */
export class ListOrganizationUsersUseCase {
  constructor(
    private readonly directory: Pick<
      IOrganizationDirectory,
      "findClinicIds" | "findClinics"
    >,
    private readonly members: Pick<
      IOrganizationMembers,
      "membersOf" | "findPeople"
    >,
  ) {}

  async execute(organizationId: ULID): Promise<OrganizationUser[]> {
    const clinicIds = await this.directory.findClinicIds(organizationId);
    const [clinics, ...memberLists] = await Promise.all([
      this.directory.findClinics(clinicIds),
      this.members.membersOf({ type: "ORGANIZATION", id: organizationId }),
      ...clinicIds.map((id) => this.members.membersOf({ type: "CLINIC", id })),
    ]);
    const clinicNames = new Map(clinics.map(({ id, name }) => [id, name]));
    // Por usuario, en el orden de sus ids: el de su alta.
    const byUser = new Map<ULID, Member[]>();
    for (const member of memberLists
      .flat()
      .sort((a, b) => a.userId.localeCompare(b.userId))) {
      byUser.set(member.userId, [...(byUser.get(member.userId) ?? []), member]);
    }
    const people = await this.members.findPeople([...byUser.keys()]);
    const personById = new Map(people.map((person) => [person.id, person]));

    return [...byUser].flatMap(([userId, memberships]) => {
      const person = personById.get(userId);
      if (!person) return [];
      return [
        {
          name: person.name,
          lastName: person.lastName,
          email: person.email,
          phone: person.phone,
          invitationStatus: person.passwordPending ? "pending" : null,
          accesses: memberships
            .map(({ resourceType, resourceId, role }) =>
              resourceType === "ORGANIZATION"
                ? { clinicId: null, clinicName: null, role }
                : {
                    clinicId: resourceId,
                    clinicName: clinicNames.get(resourceId) ?? "",
                    role,
                  },
            )
            .sort(byAccess),
        },
      ];
    });
  }
}
