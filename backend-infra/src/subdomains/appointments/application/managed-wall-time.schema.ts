import { z } from "zod";
import { type WallTime, wallTimeSchema } from "../../../clinic-time";

/**
 * Una hora de pared de la sede como la manda la página del link
 * (`AAAA-MM-DDTHH:mm`), con los mensajes del api de Railway. La usan cancelar
 * y reprogramar.
 */
export const managedWallTimeSchema = z
  .string({ error: "La fecha y hora deben tener formato YYYY-MM-DDTHH:mm" })
  .regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/, {
    error: "La fecha y hora deben tener formato YYYY-MM-DDTHH:mm",
  })
  .transform((value): WallTime => {
    const [date, time] = value.split("T");
    return { date, time };
  })
  .refine((wall) => wallTimeSchema.safeParse(wall).success, {
    error: "La fecha y hora deben existir",
  });
