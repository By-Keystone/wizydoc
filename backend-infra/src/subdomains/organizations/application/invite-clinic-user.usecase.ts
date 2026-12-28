import type { ULID } from "ulid";
import { z } from "zod";
import { INVALID_REQUEST } from "../../../http/messages";
import { specialtySchema } from "../../../specialties";
import type { NewInvitee } from "../domain/repository/member-assignments.repository";
import type {
  IOrganizationMembers,
  Person,
} from "../domain/repository/organization-members.repository";
import type { IOrganizationDirectory } from "../domain/repository/organization-directory.repository";
import {
  type InviteeSteps,
  type InviteOutcome,
  inviteePersonShape,
  updatedMessage,
} from "./invitee-steps";
import type { IAccountOwners } from "./ports/account-owners.port";

const MAX_SPECIALTIES = 5;
export const INVALID_DOCTOR_SPECIALTIES =
  "Elige de 1 a 5 especialidades de la lista.";

// Los campos de Railway (`inviteUserBodySchema`).
export const inviteClinicUserBodySchema = z
  .object(
    {
      ...inviteePersonShape,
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
    private readonly steps: InviteeSteps,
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
      // Al dueño no se le quita poder: dejar de atender en la sede sí lo es,
      // y sumarlo como médico no.
      if (
        existing.role === "DOCTOR" &&
        (await this.owners.findOwnerUserId(accountId)) === found.id
      ) {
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
      newInvitee = await this.steps.newInvitee(accountId, body);
      if (!newInvitee) {
        // Otro pedido acaba de crear a esta persona: con lo que guardó, otra
        // vez desde el principio, una sola vez.
        return reread
          ? { kind: "conflict" }
          : this.execute(input, { reread: true });
      }
      person = { ...newInvitee, passwordPending: true };
    }

    const saved = await this.steps.saveOrRollBack(newInvitee, {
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
      ? await this.steps.sendInvitation(person, clinic.name, invitedBy)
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
      return updatedMessage(isSelf, fullName, invitationSent);
    }
    if (isSelf && role === "DOCTOR") {
      return `Listo. Ya atiendes en ${clinicName}. Configura tus horarios para aparecer en el link de reserva.`;
    }
    return invitationSent
      ? `Invitación enviada. ${fullName} aparece en los usuarios de ${clinicName}.`
      : `Listo. ${fullName} ya tiene acceso a ${clinicName}.`;
  }
}
