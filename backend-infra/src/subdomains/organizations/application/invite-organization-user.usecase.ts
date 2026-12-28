import type { ULID } from "ulid";
import { z } from "zod";
import { INVALID_REQUEST } from "../../../http/messages";
import type {
  MembershipChange,
  MembershipRemoval,
  NewInvitee,
} from "../domain/repository/member-assignments.repository";
import type {
  IOrganizationMembers,
  Member,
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
import type { IPendingAppointments } from "./ports/pending-appointments.port";

// Una transacción de DynamoDB tiene como mucho 100 ítems: la persona, su
// membership de la organización y una por sede.
const MAX_CLINICS_PER_ASSIGNMENT = 98;

export const inviteOrganizationUserBodySchema = z.object(
  {
    ...inviteePersonShape,
    role: z.enum(["ADMIN", "USER"], { error: "Elige un rol" }),
  },
  { error: INVALID_REQUEST },
);

export type InviteOrganizationUserBody = z.output<
  typeof inviteOrganizationUserBodySchema
>;

export interface InviteOrganizationUserInput {
  /** La de la membership que resolvió la policy, nunca un dato del pedido. */
  accountId: ULID;
  organizationId: ULID;
  invitedBy: ULID;
  body: InviteOrganizationUserBody;
}

export interface AttendingClinic {
  clinicId: ULID;
  clinicName: string;
}

export type InviteOrganizationUserResult =
  | {
      kind: "assigned";
      outcome: InviteOutcome;
      invitationSent: boolean;
      message: string;
      /** Sólo al bajar a un administrador. */
      stoppedAttending?: AttendingClinic[];
      stillAttending?: (AttendingClinic & { pendingAppointments: number })[];
    }
  | { kind: "other-account" }
  | { kind: "own-role" }
  | { kind: "owner-role" }
  | { kind: "conflict" };

const byName = (a: AttendingClinic, b: AttendingClinic) =>
  a.clinicName.localeCompare(b.clinicName, "es");

/**
 * Invitar a una persona a la organización, como `POST /organization/:id/
 * invitations` de Railway (docs/spec/user-invitations). Promoverla a `ADMIN`
 * la deja como médico de cada sede donde todavía no está; bajarla a `USER` le
 * quita las sedes donde no tiene citas por atender.
 */
export class InviteOrganizationUserUseCase {
  constructor(
    private readonly directory: Pick<
      IOrganizationDirectory,
      "findOrganizationNames" | "findClinicIds" | "findClinics"
    >,
    private readonly members: Pick<
      IOrganizationMembers,
      "findPersonByEmail" | "membershipsOf"
    >,
    private readonly owners: IAccountOwners,
    private readonly appointments: IPendingAppointments,
    private readonly steps: InviteeSteps,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async execute(
    input: InviteOrganizationUserInput,
    { reread = false } = {},
  ): Promise<InviteOrganizationUserResult> {
    const { accountId, organizationId, invitedBy, body } = input;
    const [[organization], clinicIds] = await Promise.all([
      this.directory.findOrganizationNames([organizationId]),
      this.directory.findClinicIds(organizationId),
    ]);
    if (!organization) {
      throw new Error("La policy dejó pasar una organización que no existe");
    }

    const found = await this.members.findPersonByEmail(body.email);
    if (found && found.accountId !== accountId) {
      return { kind: "other-account" };
    }
    const memberships = found ? await this.members.membershipsOf(found.id) : [];
    const existing = memberships.find(
      ({ resourceId }) => resourceId === organizationId,
    );

    // Las reglas antes que Cognito: un pedido rechazado no deja un usuario.
    if (found && existing && existing.role !== body.role) {
      if (found.id === invitedBy) return { kind: "own-role" };
      // Al dueño no se le quita poder; dárselo sí, para que nadie lo deje
      // fijo como `USER` en una organización de su propia cuenta.
      if (
        existing.role === "ADMIN" &&
        (await this.owners.findOwnerUserId(accountId)) === found.id
      ) {
        return { kind: "owner-role" };
      }
    }

    // Promover escribe una membership por sede: no puede pasar del límite de
    // una transacción. Antes de Cognito, para no dejar un usuario suelto.
    if (
      body.role === "ADMIN" &&
      existing?.role !== "ADMIN" &&
      clinicIds.length > MAX_CLINICS_PER_ASSIGNMENT
    ) {
      throw new Error("La organización tiene más sedes de las que caben");
    }

    let person: Person;
    let newInvitee: NewInvitee | undefined;
    if (found) {
      person = found;
    } else {
      newInvitee = await this.steps.newInvitee(accountId, body);
      if (!newInvitee) {
        // Otro pedido acaba de crear a esta persona: otra vez desde el
        // principio con lo que guardó, una sola vez.
        return reread
          ? { kind: "conflict" }
          : this.execute(input, { reread: true });
      }
      person = { ...newInvitee, passwordPending: true };
    }

    const promoted = body.role === "ADMIN" && existing?.role !== "ADMIN";
    const demoted = body.role === "USER" && existing?.role === "ADMIN";
    const inOrganization = new Set(clinicIds);
    const clinicMemberships = memberships.filter(({ resourceId }) =>
      inOrganization.has(resourceId),
    );
    const stepDown = demoted
      ? await this.stepDown(person.id, clinicMemberships)
      : undefined;

    const saved = await this.steps.saveOrRollBack(newInvitee, {
      changes: [
        {
          membership: {
            userId: person.id,
            resourceId: organizationId,
            resourceType: "ORGANIZATION",
            accountId,
            role: body.role,
          },
          previousRole: existing?.role ?? null,
        },
        ...(promoted
          ? this.attendEverywhere(
              person.id,
              accountId,
              clinicIds,
              clinicMemberships,
            )
          : []),
      ],
      removals: stepDown?.removals,
    });
    if (saved === "conflict") return { kind: "conflict" };

    const outcome: InviteOutcome = existing ? "updated" : "created";
    const invitationSent = person.passwordPending
      ? await this.steps.sendInvitation(person, organization.name, invitedBy)
      : false;
    const fullName = `${person.name} ${person.lastName}`;
    const message =
      outcome === "updated"
        ? updatedMessage(person.id === invitedBy, fullName, invitationSent)
        : invitationSent
          ? "Invitación enviada."
          : `Listo. ${fullName} ya tiene acceso a todas las sedes de ${organization.name}.`;

    if (!stepDown)
      return { kind: "assigned", outcome, invitationSent, message };
    const [stopped, kept] = await this.withClinicNames(stepDown);
    return {
      kind: "assigned",
      outcome,
      invitationSent,
      message: `${message}${stepDownSummary(stopped, kept)}`,
      stoppedAttending: stopped,
      stillAttending: kept,
    };
  }

  // Como `grantAttending` de Railway: médico, sin especialidades, de cada sede
  // de la organización donde no tiene ya otro acceso.
  private attendEverywhere(
    userId: ULID,
    accountId: ULID,
    clinicIds: readonly ULID[],
    clinicMemberships: readonly Member[],
  ): MembershipChange[] {
    const present = new Set(
      clinicMemberships.map(({ resourceId }) => resourceId),
    );
    return clinicIds
      .filter((clinicId) => !present.has(clinicId))
      .map((clinicId) => ({
        membership: {
          userId,
          resourceId: clinicId,
          resourceType: "CLINIC",
          accountId,
          role: "DOCTOR",
        },
        previousRole: null,
      }));
  }

  // Sale de las sedes donde ya no tiene citas por atender; con citas
  // pendientes sigue como médico, como en Railway. A diferencia de Railway, la
  // membership se borra con sus especialidades: si vuelve, se eligen de nuevo.
  private async stepDown(userId: ULID, clinicMemberships: readonly Member[]) {
    const now = this.now();
    const doctors = clinicMemberships.filter(({ role }) => role === "DOCTOR");
    const pending = await Promise.all(
      doctors.map(({ resourceId }) =>
        this.appointments.countPending(resourceId, userId, now),
      ),
    );
    const removals: MembershipRemoval[] = [];
    const kept: { clinicId: ULID; pendingAppointments: number }[] = [];
    doctors.forEach(({ resourceId }, index) => {
      const pendingAppointments = pending[index] ?? 0;
      if (pendingAppointments > 0) {
        kept.push({ clinicId: resourceId, pendingAppointments });
      } else {
        removals.push({ userId, resourceId, role: "DOCTOR" });
      }
    });
    return { removals, kept };
  }

  private async withClinicNames({
    removals,
    kept,
  }: {
    removals: MembershipRemoval[];
    kept: { clinicId: ULID; pendingAppointments: number }[];
  }) {
    const clinics = await this.directory.findClinics([
      ...removals.map(({ resourceId }) => resourceId),
      ...kept.map(({ clinicId }) => clinicId),
    ]);
    const names = new Map(clinics.map(({ id, name }) => [id, name]));
    const named = (clinicId: ULID) => ({
      clinicId,
      clinicName: names.get(clinicId) ?? "",
    });
    return [
      removals.map(({ resourceId }) => named(resourceId)).sort(byName),
      kept
        .map(({ clinicId, pendingAppointments }) => ({
          ...named(clinicId),
          pendingAppointments,
        }))
        .sort(byName),
    ] as const;
  }
}

// El texto de Railway (`stepDownSummary`).
const stepDownSummary = (
  stopped: readonly AttendingClinic[],
  kept: readonly (AttendingClinic & { pendingAppointments: number })[],
): string => {
  const list = new Intl.ListFormat("es", { type: "conjunction" });
  return [
    stopped.length > 0
      ? ` Dejó de atender en ${list.format(stopped.map(({ clinicName }) => clinicName))}.`
      : "",
    kept.length > 0
      ? ` Sigue atendiendo en ${list.format(
          kept.map(
            ({ clinicName, pendingAppointments }) =>
              `${clinicName} (${pendingAppointments} ${pendingAppointments === 1 ? "cita pendiente" : "citas pendientes"})`,
          ),
        )}.`
      : "",
  ].join("");
};
