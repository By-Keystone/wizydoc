import type { ULID } from "ulid";
import { z } from "zod";
import type { MembershipRole } from "../domain/organization.entity";
import type { IOrganizationMembers } from "../domain/repository/organization-members.repository";
import type { IOrganizationDirectory } from "../domain/repository/organization-directory.repository";
import type { IAccountOwners } from "./ports/account-owners.port";
import type { IPendingAppointments } from "./ports/pending-appointments.port";

const INVALID_EMAIL = "Correo inválido";

// Como el registro: se recorta y se pasa a minúsculas. Va en el cuerpo para
// que el correo no quede en los logs.
export const lookupOrganizationUserBodySchema = z.object(
  {
    email: z
      .string({ error: INVALID_EMAIL })
      .trim()
      .toLowerCase()
      .pipe(z.email({ error: INVALID_EMAIL })),
  },
  { error: INVALID_EMAIL },
);

export interface LookedUpUser {
  name: string;
  lastName: string;
  phone: string;
  isAccountOwner: boolean;
  organizationRole: MembershipRole | null;
  clinics: {
    clinicId: ULID;
    role: MembershipRole;
    specialties: string[];
    pendingAppointments: number;
  }[];
}

export interface LookupOrganizationUserInput {
  /** La de la membership que resolvió la policy, nunca un dato del pedido. */
  accountId: ULID;
  organizationId: ULID;
  email: string;
}

/**
 * Una persona de la cuenta por su correo, para precargar «Invitar», como
 * `POST /organization/:id/users/lookup` de Railway
 * (docs/spec/user-invitations). Una de otra cuenta no existe para este pedido.
 */
export class LookupOrganizationUserUseCase {
  constructor(
    private readonly directory: Pick<IOrganizationDirectory, "findClinicIds">,
    private readonly members: Pick<
      IOrganizationMembers,
      "findPersonByEmail" | "membershipsOf"
    >,
    private readonly owners: IAccountOwners,
    private readonly appointments: IPendingAppointments,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async execute({
    accountId,
    organizationId,
    email,
  }: LookupOrganizationUserInput): Promise<LookedUpUser | null> {
    const person = await this.members.findPersonByEmail(email);
    if (!person || person.accountId !== accountId) return null;

    const [clinicIds, memberships, ownerUserId] = await Promise.all([
      this.directory.findClinicIds(organizationId),
      this.members.membershipsOf(person.id),
      this.owners.findOwnerUserId(accountId),
    ]);
    const inOrganization = new Set(clinicIds);
    const now = this.now();
    const clinics = await Promise.all(
      memberships
        .filter(({ resourceId }) => inOrganization.has(resourceId))
        .map(async ({ resourceId, role, specialties }) => ({
          clinicId: resourceId,
          role,
          specialties,
          pendingAppointments:
            role === "DOCTOR"
              ? await this.appointments.countPending(resourceId, person.id, now)
              : 0,
        })),
    );
    return {
      name: person.name,
      lastName: person.lastName,
      phone: person.phone,
      isAccountOwner: ownerUserId === person.id,
      organizationRole:
        memberships.find(({ resourceId }) => resourceId === organizationId)
          ?.role ?? null,
      clinics,
    };
  }
}
