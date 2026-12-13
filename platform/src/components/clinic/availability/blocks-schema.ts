import z from "zod";
import { MAX_AVAILABILITY_BLOCKS } from "./validate-schedule";

// La forma de un horario que llega del cliente a una server action. Las horas
// y los solapes los revisa `validateSchedule`, la misma regla que el
// formulario. El mínimo y su mensaje los pone cada action.
export const scheduleBlocksSchema = z
  .array(
    z.object({
      dayOfWeek: z.number().int().min(0).max(6),
      startTime: z.string(),
      endTime: z.string(),
    }),
  )
  .max(MAX_AVAILABILITY_BLOCKS);
