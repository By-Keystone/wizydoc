import { type ULID, ulid } from "ulid";
import { z } from "zod";
import { southAmericanPhoneSchema } from "../../../phone";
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
import type { Person } from "../domain/repository/organization-members.repository";
import type { IInvitationEmails } from "./ports/invitation-emails.port";
import type { IInviteeIdentities } from "./ports/invitee-identities.port";

const MAX_NAME_LENGTH = 100;
const INVALID_EMAIL = "Correo inválido";
// Más que lo que tarda la Lambda (15 segundos): un usuario de Cognito de
// invitado sin usuario en la tabla con esta edad ya no tiene un pedido en curso.
const STALE_INVITEE_MILLISECONDS = 60 * 1000;

/**
 * Los datos de la persona que se invita, iguales para una sede y para una
 * organización (docs/spec/user-invitations). El nombre y el celular se
 * validan como «Tus datos»: son los suyos hasta que ella los cambie.
 */
export const inviteePersonShape = {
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
};

export type InviteePerson = z.output<z.ZodObject<typeof inviteePersonShape>>;

export type InviteOutcome = "created" | "updated";

/** El texto de Railway (`buildMessage`) para quien ya tenía acceso. */
export const updatedMessage = (
  isSelf: boolean,
  fullName: string,
  invitationSent: boolean,
): string =>
  isSelf
    ? "Guardamos tus cambios."
    : `Guardamos los cambios de ${fullName}.${invitationSent ? " Le reenviamos la invitación." : ""}`;

/**
 * Los pasos de invitar que no dependen de a qué se invita: crear a la persona
 * en Cognito, guardar sin dejar un usuario suelto y mandar el link.
 */
export class InviteeSteps {
  constructor(
    private readonly identities: IInviteeIdentities,
    private readonly assignments: IMemberAssignments,
    private readonly invitations: IInvitations,
    private readonly emails: IInvitationEmails,
    private readonly now: () => Date = () => new Date(),
    private readonly newId: () => ULID = () => ulid() as ULID,
  ) {}

  // Si la transacción no se guarda, por un conflicto o por cualquier error, el
  // usuario de Cognito recién creado se borra: si no, el correo quedaría tomado
  // sin nadie en la tabla.
  async saveOrRollBack(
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
  async newInvitee(
    accountId: ULID,
    body: InviteePerson,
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
  async sendInvitation(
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
}
