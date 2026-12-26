import type { ULID } from "ulid";
import type { Invitation } from "../invitation.entity";

export interface IInvitations {
  /**
   * Guarda la invitación, reemplazando la anterior de la persona, salvo que se
   * haya mandado otra después de `notIssuedSince`. `false` si no se guardó:
   * entonces no se manda el correo. Lo comprueba la escritura, así que dos
   * pedidos a la vez no mandan dos correos.
   */
  issue(invitation: Invitation, notIssuedSince: Date): Promise<boolean>;
  /** Borra la invitación si todavía es esa; la que la reemplazó queda. */
  withdraw(userId: ULID, secretHash: string): Promise<void>;
}
