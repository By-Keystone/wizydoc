import { type ULID, ulid } from "ulid";
import { z } from "zod";
import { INVALID_REQUEST } from "../../../http/messages";
import { southAmericanPhoneSchema } from "../../../phone";
import { specialtySchema } from "../../../specialties";
import { trimmedTextSchema } from "../../../trimmed-text";
import {
  createInvitation,
  invitationCooldownStart,
} from "../domain/invitation.entity";
import type { IInvitations } from "../domain/repository/invitations.repository";
import type {
  Assignment,
  IMemberAssignments,
  NewInvitee,
} from "../domain/repository/member-assignments.repository";
import type {
  IOrganizationMembers,
  Person,
} from "../domain/repository/organization-members.repository";
import type { IOrganizationDirectory } from "../domain/repository/organization-directory.repository";
import type { IAccountOwners } from "./ports/account-owners.port";
import type { IInvitationEmails } from "./ports/invitation-emails.port";
import type { IInviteeIdentities } from "./ports/invitee-identities.port";

const MAX_SPECIALTIES = 5;
// Más que lo que tarda la Lambda (15 segundos): un usuario de Cognito de
// invitado sin usuario en la tabla con esta edad ya no tiene un pedido en curso.
const STALE_INVITEE_MILLISECONDS = 60 * 1000;
const MAX_NAME_LENGTH = 100;
const INVALID_EMAIL = "Correo inválido";
export const INVALID_DOCTOR_SPECIALTIES =
  "Elige de 1 a 5 especialidades de la lista.";

// Los campos de Railway (`inviteUserBodySchema`). El nombre y el teléfono se
// validan como «Tus datos», porque son los datos de la persona hasta que ella
// los cambie.
export const inviteClinicUserBodySchema = z
  .object(
    {
      email: z
        .string({ error: INVALID_EMAIL })
        .trim()
        .toLowerCase()
        .pipe(z.email({ error: INVALID_EMAIL })),
      name: trimmedTextSchema({
        maxLength: MAX_NAME_LENGTH,
        missing: "Escribe el nombre.",
        tooLong: "El nombre no puede tener más de 100 caracteres.",
      }),
      lastName: trimmedTextSchema({
        maxLength: MAX_NAME_LENGTH,
        missing: "Escribe el apellido.",
        tooLong: "El apellido no puede tener más de 100 caracteres.",
      }),
      phone: southAmericanPhoneSchema("Escribe el celular."),
      role: z.enum(["DOCTOR", "USER"], { error: "Elige un rol" }),
      specialties: z
        .array(specialtySchema(INVALID_DOCTOR_SPECIALTIES), {
          error: INVALID_DOCTOR_SPECIALTIES,
        })
        .optional(),
    },
    { error: INVALID_REQUEST },
  )
  .refine(
    ({ role, specialties = [] }) =>
      role !== "DOCTOR" ||
      (specialties.length >= 1 &&
        specialties.length <= MAX_SPECIALTIES &&
        new Set(specialties).size === specialties.length),
    { error: INVALID_DOCTOR_SPECIALTIES, path: ["specialties"] },
  );

export type InviteClinicUserBody = z.output<typeof inviteClinicUserBodySchema>;

export interface InviteClinicUserInput {
  /** La de la membership que resolvió la policy, nunca un dato del pedido. */
  accountId: ULID;
  clinicId: ULID;
  invitedBy: ULID;
  body: InviteClinicUserBody;
}

export type InviteOutcome = "created" | "updated";

export type InviteClinicUserResult =
  | {
      kind: "assigned";
      outcome: InviteOutcome;
      invitationSent: boolean;
      message: string;
    }
  | { kind: "doctor-forbidden" }
  | { kind: "other-account" }
  | { kind: "clinic-admin" }
  | { kind: "own-role" }
  | { kind: "owner-role" }
  | { kind: "conflict" };

/**
 * Invitar a una persona a una sede, como `POST /clinic/:id/invitations` de
 * Railway (docs/spec/user-invitations): crea a la persona si el correo es
 * nuevo, le da acceso desde ya y, si no tiene contraseña, le manda el link.
 */
export class InviteClinicUserUseCase {
  constructor(
    private readonly directory: Pick<IOrganizationDirectory, "findClinics">,
    private readonly members: Pick<
      IOrganizationMembers,
      "findPersonByEmail" | "membershipsOf"
    >,
    private readonly owners: IAccountOwners,
    private readonly identities: IInviteeIdentities,
    private readonly assignments: IMemberAssignments,
    private readonly invitations: IInvitations,
    private readonly emails: IInvitationEmails,
    private readonly now: () => Date = () => new Date(),
    private readonly newId: () => ULID = () => ulid() as ULID,
  ) {}

  async execute(
    input: InviteClinicUserInput,
    { reread = false } = {},
  ): Promise<InviteClinicUserResult> {
    const { accountId, clinicId, invitedBy, body } = input;
    const [clinic] = await this.directory.findClinics([clinicId]);
    if (!clinic) throw new Error("La policy dejó pasar una sede que no existe");

    const found = await this.members.findPersonByEmail(body.email);
    if (found && found.accountId !== accountId) {
      return { kind: "other-account" };
    }
    const existing = found
      ? (await this.members.membershipsOf(found.id)).find(
          ({ resourceId }) => resourceId === clinicId,
        )
      : undefined;

    // Las reglas antes que Cognito: un pedido rechazado no deja un usuario.
    if (existing?.role === "ADMIN") return { kind: "clinic-admin" };
    if (found && existing && existing.role !== body.role) {
      // Nadie cambia su propio rol ni el del dueño (docs/spec/user-invitations).
      if (found.id === invitedBy) return { kind: "own-role" };
      if ((await this.owners.findOwnerUserId(accountId)) === found.id) {
        return { kind: "owner-role" };
      }
    }
    // Como en Railway, las especialidades de un médico las asigna sólo un
    // `ADMIN` de la organización, no un `ADMIN` directo de la sede: también
    // para quitarle al médico que ya atiende.
    if (
      (body.role === "DOCTOR" || existing?.role === "DOCTOR") &&
      !(await this.isOrganizationAdmin(invitedBy, clinic.organizationId))
    ) {
      return { kind: "doctor-forbidden" };
    }

    let person: Person;
    let newInvitee: NewInvitee | undefined;
    if (found) {
      person = found;
    } else {
      newInvitee = await this.newInvitee(accountId, body);
      if (!newInvitee) {
        // Otro pedido acaba de crear a esta persona: con lo que guardó, otra
        // vez desde el principio, una sola vez.
        return reread
          ? { kind: "conflict" }
          : this.execute(input, { reread: true });
      }
      person = { ...newInvitee, passwordPending: true };
    }

    const saved = await this.saveOrRollBack(newInvitee, {
      changes: [
        {
          membership: {
            userId: person.id,
            resourceId: clinicId,
            resourceType: "CLINIC",
            accountId,
            role: body.role,
            ...(body.role === "DOCTOR" && { specialties: body.specialties }),
          },
          previousRole: existing?.role ?? null,
        },
      ],
    });
    if (saved === "conflict") return { kind: "conflict" };

    const outcome: InviteOutcome = existing ? "updated" : "created";
    const invitationSent = person.passwordPending
      ? await this.sendInvitation(person, clinic.name, invitedBy)
      : false;
    return {
      kind: "assigned",
      outcome,
      invitationSent,
      message: this.message({
        outcome,
        invitationSent,
        isSelf: person.id === invitedBy,
        role: body.role,
        fullName: `${person.name} ${person.lastName}`,
        clinicName: clinic.name,
      }),
    };
  }

  private async isOrganizationAdmin(
    userId: ULID,
    organizationId: ULID,
  ): Promise<boolean> {
    return (await this.members.membershipsOf(userId)).some(
      ({ resourceId, role }) =>
        resourceId === organizationId && role === "ADMIN",
    );
  }

  // Si la transacción no se guarda, por un conflicto o por cualquier error, el
  // usuario de Cognito recién creado se borra: si no, el correo quedaría tomado
  // sin nadie en la tabla.
  private async saveOrRollBack(
    newInvitee: NewInvitee | undefined,
    assignment: Omit<Assignment, "newInvitee">,
  ): Promise<"saved" | "conflict"> {
    let saved: "saved" | "conflict";
    try {
      saved = await this.assignments.save({ newInvitee, ...assignment });
    } catch (error) {
      if (newInvitee) await this.identities.delete(newInvitee.cognitoSub);
      throw error;
    }
    if (saved === "conflict" && newInvitee) {
      await this.identities.delete(newInvitee.cognitoSub);
    }
    return saved;
  }

  // Su usuario de Cognito primero: es lo que garantiza uno por correo. Si ya
  // existe, otro pedido lo acaba de crear con su usuario de la tabla todavía en
  // camino, o quedó suelto de un pedido que falló: ése se borra y se crea otro.
  private async newInvitee(
    accountId: ULID,
    body: InviteClinicUserBody,
  ): Promise<NewInvitee | undefined> {
    let cognitoSub = await this.identities.createWithoutPassword(body.email);
    if (!cognitoSub) {
      const staleBefore = new Date(
        this.now().getTime() - STALE_INVITEE_MILLISECONDS,
      );
      if (
        !(await this.identities.deleteStaleInvitee(body.email, staleBefore))
      ) {
        return undefined;
      }
      cognitoSub = await this.identities.createWithoutPassword(body.email);
      if (!cognitoSub) return undefined;
    }
    return {
      id: this.newId(),
      accountId,
      email: body.email,
      name: body.name,
      lastName: body.lastName,
      phone: body.phone,
      cognitoSub,
      createdAt: this.now(),
    };
  }

  // Si el correo falla, se retira la invitación recién guardada y el pedido
  // falla: volver a invitar la reenvía.
  private async sendInvitation(
    person: Person,
    resourceName: string,
    invitedBy: ULID,
  ): Promise<boolean> {
    const now = this.now();
    const invitation = createInvitation(
      { userId: person.id, resourceName, invitedBy },
      now,
    );
    if (
      !(await this.invitations.issue(invitation, invitationCooldownStart(now)))
    ) {
      return false;
    }
    try {
      await this.emails.sendInvitation({
        email: person.email,
        fullName: `${person.name} ${person.lastName}`,
        resourceName,
        token: invitation.token,
      });
      return true;
    } catch (error) {
      // El error del correo es el que importa: si el retiro también falla, la
      // invitación queda y vence sola, y reenviarla espera los 5 minutos.
      await this.invitations
        .withdraw(person.id, invitation.secretHash)
        .catch(() => undefined);
      throw error;
    }
  }

  // Los textos de Railway (`buildMessage`), para una sede.
  private message({
    outcome,
    invitationSent,
    isSelf,
    role,
    fullName,
    clinicName,
  }: {
    outcome: InviteOutcome;
    invitationSent: boolean;
    isSelf: boolean;
    role: "DOCTOR" | "USER";
    fullName: string;
    clinicName: string;
  }): string {
    if (outcome === "updated") {
      if (isSelf) return "Guardamos tus cambios.";
      return `Guardamos los cambios de ${fullName}.${invitationSent ? " Le reenviamos la invitación." : ""}`;
    }
    if (isSelf && role === "DOCTOR") {
      return `Listo. Ya atiendes en ${clinicName}. Configura tus horarios para aparecer en el link de reserva.`;
    }
    return invitationSent
      ? `Invitación enviada. ${fullName} aparece en los usuarios de ${clinicName}.`
      : `Listo. ${fullName} ya tiene acceso a ${clinicName}.`;
  }
}
