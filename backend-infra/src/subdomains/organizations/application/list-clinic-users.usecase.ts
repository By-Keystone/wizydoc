import type { ULID } from "ulid";
import type { MembershipRole } from "../domain/organization.entity";
import type {
  IOrganizationMembers,
  Person,
} from "../domain/repository/organization-members.repository";

export interface ClinicUser {
  userId: ULID;
  name: string;
  lastName: string;
  email: string;
  phone: string;
  role: MembershipRole;
  specialties: string[];
}

/**
 * Los miembros de la sede, como `GET /clinic/:id/users` de Railway
 * (docs/spec/user-invitations): sólo las membership directas, en el orden de
 * sus usuarios. Quién puede verlo lo decide la policy.
 */
export class ListClinicUsersUseCase {
  constructor(
    private readonly members: Pick<
      IOrganizationMembers,
      "membersOf" | "findPeople"
    >,
  ) {}

  async execute(clinicId: ULID): Promise<ClinicUser[]> {
    const members = await this.members.membersOf({
      type: "CLINIC",
      id: clinicId,
    });
    const people = new Map<ULID, Person>(
      (await this.members.findPeople(members.map(({ userId }) => userId))).map(
        (person) => [person.id, person],
      ),
    );
    return members.flatMap(({ userId, role, specialties }) => {
      const person = people.get(userId);
      if (!person) return [];
      const { name, lastName, email, phone } = person;
      return [{ userId, name, lastName, email, phone, role, specialties }];
    });
  }
}
