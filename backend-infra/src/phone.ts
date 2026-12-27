import { parsePhoneNumberFromString } from "libphonenumber-js/min";
import { z } from "zod";

// El celular de una persona: los diez países de Sudamérica de habla hispana o portuguesa
// (docs/spec/phone-south-america/spec.md). El código de llamada de cada uno es
// sólo suyo, así que basta con él para saber si el número es de la lista.
const SOUTH_AMERICA_CALLING_CODES = new Set([
  "51", // Perú
  "54", // Argentina
  "591", // Bolivia
  "55", // Brasil
  "56", // Chile
  "57", // Colombia
  "593", // Ecuador
  "595", // Paraguay
  "598", // Uruguay
  "58", // Venezuela
]);

// Sin `+`, el número es de Perú, como antes de abrir Sudamérica.
const DEFAULT_COUNTRY = "PE";
const PERU_CALLING_CODE = "51";
const MAX_PERU_NATIONAL_LENGTH = 9;
const ONLY_PHONE_CHARACTERS = /^\+?[\d\s\-()]+$/;
const NOT_SOUTH_AMERICA = "Por ahora sólo aceptamos números de Sudamérica.";
const INVALID_PHONE = "Revisa el número: no es válido para ese país.";

// «51987654321» sin `+` ya trae el código de Perú: se acepta como antes.
const withPeruCode = (phone: string): string => {
  if (phone.startsWith("+")) return phone;
  const digits = phone.replace(/\D/g, "");
  const hasPeruCode =
    digits.startsWith(PERU_CALLING_CODE) &&
    digits.length > MAX_PERU_NATIONAL_LENGTH;
  return hasPeruCode ? `+${digits}` : phone;
};

/**
 * Un celular de Sudamérica en E.164 (`+51987654321`). Lo usan «Tus datos»
 * (`users`) y la invitación (`organizations`); cada uno pone su mensaje de
 * «falta», porque uno habla de la persona y el otro de quien invita.
 */
export const southAmericanPhoneSchema = (missing: string) =>
  z
    .string({ error: missing })
    .trim()
    .min(1, { error: missing })
    .transform((raw, context) => {
      const parsed = ONLY_PHONE_CHARACTERS.test(raw)
        ? parsePhoneNumberFromString(withPeruCode(raw), DEFAULT_COUNTRY)
        : undefined;

      if (
        parsed &&
        !SOUTH_AMERICA_CALLING_CODES.has(parsed.countryCallingCode)
      ) {
        context.addIssue({ code: "custom", message: NOT_SOUTH_AMERICA });
        return z.NEVER;
      }
      if (!parsed?.isValid()) {
        context.addIssue({ code: "custom", message: INVALID_PHONE });
        return z.NEVER;
      }
      return parsed.number;
    });
