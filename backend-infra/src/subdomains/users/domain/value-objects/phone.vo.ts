import type { z } from "zod";
import { southAmericanPhoneSchema } from "../../../../phone";

// Las reglas viven en la raíz (`src/phone.ts`): la invitación de
// `organizations` también pide un celular (docs/spec/user-invitations).
export const phoneSchema = southAmericanPhoneSchema(
  "Escribe tu celular.",
).brand<"PhoneVO">();

export type PhoneVO = z.output<typeof phoneSchema>;
