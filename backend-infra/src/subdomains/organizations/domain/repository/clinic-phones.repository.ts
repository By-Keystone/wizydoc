import type { ULID } from "ulid";

/** El «WhatsApp o teléfono para pacientes» de la sede, en su ítem. */
export interface IClinicPhones {
  /**
   * Guarda el número, o lo quita con `null`. `false` si la sede no existe o
   * no es de la cuenta.
   */
  save(accountId: ULID, clinicId: ULID, phone: string | null): Promise<boolean>;
}
