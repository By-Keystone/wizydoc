import "server-only";

import {
  getCountryCallingCode,
  parsePhoneNumberFromString,
} from "libphonenumber-js/min";
import z from "zod";
import { SOUTH_AMERICA_COUNTRIES } from "./phone-countries";

// Las mismas reglas y los mismos mensajes que `PUT /api/users/me`
// (backend-infra: person-name.vo.ts, phone.vo.ts y treatment.vo.ts). Si
// cambian allá, se cambian aquí: así el error sale bajo su campo sin esperar al
// backend.
const MAX_NAME_LENGTH = 100;
const MISSING_PHONE = "Escribe tu celular.";
const NOT_SOUTH_AMERICA = "Por ahora sólo aceptamos números de Sudamérica.";
const INVALID_PHONE = "Revisa el número: no es válido para ese país.";
const ONLY_PHONE_CHARACTERS = /^\+?[\d\s\-()]+$/;
// Como el backend, por el código de llamada: así un número inválido de otro
// país también recibe el mensaje de Sudamérica.
const ALLOWED_CALLING_CODES = new Set<string>(
  SOUTH_AMERICA_COUNTRIES.map((country) => getCountryCallingCode(country)),
);

const nameSchema = (missing: string, tooLong: string) =>
  z
    .string({ error: missing })
    .trim()
    .min(1, { error: missing })
    .max(MAX_NAME_LENGTH, { error: tooLong });

const phoneSchema = z
  .string({ error: MISSING_PHONE })
  .trim()
  .min(1, { error: MISSING_PHONE })
  .superRefine((raw, context) => {
    // `PhoneInput` manda el número con el código del país elegido.
    const parsed = ONLY_PHONE_CHARACTERS.test(raw)
      ? parsePhoneNumberFromString(raw, "PE")
      : undefined;
    if (parsed && !ALLOWED_CALLING_CODES.has(parsed.countryCallingCode)) {
      context.addIssue({ code: "custom", message: NOT_SOUTH_AMERICA });
    } else if (!parsed?.isValid()) {
      context.addIssue({ code: "custom", message: INVALID_PHONE });
    }
  });

export const personalDataSchema = z.object({
  // «Sin tratamiento» llega como "", y un valor que no es de la lista se
  // rechaza como en el backend, en vez de cambiarlo a escondidas.
  treatment: z
    .enum(["DR", "DRA", ""], { error: "Tratamiento inválido" })
    .transform((treatment) => (treatment === "" ? null : treatment)),
  givenName: nameSchema(
    "Escribe tu nombre.",
    "El nombre no puede tener más de 100 caracteres.",
  ),
  familyName: nameSchema(
    "Escribe tu apellido.",
    "El apellido no puede tener más de 100 caracteres.",
  ),
  phone: phoneSchema,
});

export type PersonalDataInput = z.output<typeof personalDataSchema>;
export type PersonalDataFields = z.input<typeof personalDataSchema>;
