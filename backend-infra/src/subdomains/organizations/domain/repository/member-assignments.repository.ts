import type { ULID } from "ulid";
import type { MembershipRole, NewMembership } from "../organization.entity";

/** La persona que se crea al invitar un correo nuevo (docs/spec/user-invitations). */
export interface NewInvitee {
  id: ULID;
  accountId: ULID;
  /** Recortado y en minúsculas, como lo guarda `users` en `USER_EMAIL#`. */
  email: string;
  name: string;
  lastName: string;
  /** En E.164 (`+51987654321`), como lo guarda «Tus datos». */
  phone: string;
  cognitoSub: string;
  createdAt: Date;
}

/**
 * Una membership que se guarda, y el rol que tenía cuando se leyó. Reemplaza
 * el ítem entero: las especialidades que traiga son las que quedan, aunque
 * otro pedido las haya cambiado (la condición mira el acceso, no ellas).
 */
export interface MembershipChange {
  membership: NewMembership;
  /** `null` si no existía: entonces tampoco puede existir al escribir. */
  previousRole: MembershipRole | null;
}

/** Una membership que se quita, con el rol que tenía cuando se leyó. */
export interface MembershipRemoval {
  userId: ULID;
  resourceId: ULID;
  role: MembershipRole;
}

export interface Assignment {
  newInvitee?: NewInvitee;
  changes: MembershipChange[];
  removals?: MembershipRemoval[];
}

export interface IMemberAssignments {
  /**
   * Como mucho 100 ítems en total, el límite de una transacción de DynamoDB,
   * y nunca dos sobre la misma membership. Sin nada que escribir, no escribe.
   *
   * Todo en una transacción, condicionada a lo que se leyó. `conflict` si otro
   * pedido cambió algo entre la lectura y la escritura: no se guarda nada.
   */
  save(assignment: Assignment): Promise<"saved" | "conflict">;
}
