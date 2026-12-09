import { parsePhoneNumberFromString } from "libphonenumber-js/min";
import { z } from "zod";

const INVALID_PHONE = "Revisa tu número de teléfono";
const ONLY_PHONE_CHARACTERS = /^\+[\d\s\-()]+$/;

/**
 * El teléfono del paciente: con su código de país y válido para ese país,
 * de cualquier país (docs/spec/booking-reserve/spec.md). Se guarda en E.164.
 */
export const patientPhoneSchema = z
  .string({ error: INVALID_PHONE })
  .trim()
  .transform((raw, context) => {
    const parsed = ONLY_PHONE_CHARACTERS.test(raw)
      ? parsePhoneNumberFromString(raw)
      : undefined;
    if (!parsed?.isValid()) {
      context.addIssue({ code: "custom", message: INVALID_PHONE });
      return z.NEVER;
    }
    return parsed.number;
  });
