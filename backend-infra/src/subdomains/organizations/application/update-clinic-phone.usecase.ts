import type { ULID } from "ulid";
import { z } from "zod";
import {
  INVALID_CLINIC_PHONE,
  normalizeClinicPhone,
} from "../domain/clinic-phone";
import type { IClinicPhones } from "../domain/repository/clinic-phones.repository";

/** `null` o un texto vacío quitan el número. */
export const clinicPhoneInputSchema = z.object(
  {
    patientContact: z
      .string({ error: INVALID_CLINIC_PHONE })
      .nullable()
      .transform((value, context) => {
        if (value === null || value.trim() === "") return null;
        const normalized = normalizeClinicPhone(value);
        if (normalized === null) {
          context.addIssue({ code: "custom", message: INVALID_CLINIC_PHONE });
          return z.NEVER;
        }
        return normalized;
      }),
  },
  { error: INVALID_CLINIC_PHONE },
);

export type UpdateClinicPhoneResult =
  | { kind: "saved"; phone: string | null }
  | { kind: "not-found" };

/** Guarda o quita el número de la sede para sus pacientes. */
export class UpdateClinicPhoneUseCase {
  constructor(private readonly phones: IClinicPhones) {}

  async execute(
    accountId: ULID,
    clinicId: ULID,
    phone: string | null,
  ): Promise<UpdateClinicPhoneResult> {
    // La policy ya comprobó la sede, pero la escritura también se acota a la
    // cuenta, como en el api de Railway: si no coincide o la sede ya no
    // existe, no se escribe nada.
    return (await this.phones.save(accountId, clinicId, phone))
      ? { kind: "saved", phone }
      : { kind: "not-found" };
  }
}
