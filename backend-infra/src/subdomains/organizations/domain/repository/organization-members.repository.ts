import type { ULID } from "ulid";
import type {
  MembershipResourceType,
  MembershipRole,
} from "../organization.entity";

/** Una membership directa sobre una sede u organización. */
export interface Member {
  userId: ULID;
  resourceId: ULID;
  resourceType: MembershipResourceType;
  role: MembershipRole;
  /** Sólo las de un médico de sede; `[]` en las demás. */
  specialties: string[];
}

/** Lo que se muestra de una persona de la cuenta. */
export interface Person {
  id: ULID;
  accountId: ULID;
  email: string;
  name: string;
  lastName: string;
  phone: string;
  /** Invitada que todavía no creó su contraseña. */
  passwordPending: boolean;
}

export interface IOrganizationMembers {
  /** Las membership directas del recurso, en el orden de sus usuarios. */
  membersOf(resource: {
    type: MembershipResourceType;
    id: ULID;
  }): Promise<Member[]>;
  /** Las personas de esos ids; un id sin usuario se omite. */
  findPeople(userIds: readonly ULID[]): Promise<Person[]>;
  /** La persona con ese correo, de la cuenta que sea: quien la lee compara. */
  findPersonByEmail(email: string): Promise<Person | undefined>;
  /** Todas las membership de la persona. */
  membershipsOf(userId: ULID): Promise<Member[]>;
}
