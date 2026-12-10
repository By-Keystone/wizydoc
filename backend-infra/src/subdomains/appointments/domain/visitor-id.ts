import z from "zod";

/**
 * El identificador anónimo del navegador que visita el portal: un valor al
 * azar que platform guarda en una cookie. No dice quién es, sólo permite
 * reconocer que es el mismo (docs/spec/booking-closed-link/spec.md).
 */
export const visitorIdSchema = z
  .string()
  .regex(/^[A-Za-z0-9_-]{16,64}$/)
  .brand<"VisitorId">();
export type VisitorId = z.output<typeof visitorIdSchema>;
