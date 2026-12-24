import type { ULID } from "ulid";
import type { PasswordReset } from "../password-reset.entity";

export interface IPasswordResetRepository {
  /**
   * Guarda el enlace pendiente del usuario y reemplaza el anterior, salvo que
   * el anterior se haya pedido hace menos de un minuto: entonces `false` y se
   * conserva el anterior.
   */
  saveUnlessRequestedRecently(reset: PasswordReset): Promise<boolean>;
  /**
   * Gasta el enlace si es el último del usuario y no venció. `false` si no
   * sirve: no existe, venció, ya se usó o no es el último.
   */
  consume(userId: ULID, secretHash: string, now: Date): Promise<boolean>;
}
