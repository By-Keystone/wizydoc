import z from "zod";

// UUID en Railway, ULID en backend-infra: el backend valida el suyo, y
// `pathSegment` impide salirse de la ruta (D-4 de
// docs/features/pacientes-serverless/plan.md).
export const patientIdSchema = z.string().min(1).max(64);

// Llega del navegador: sólo elige entre las rutas de la sede y las de la
// organización, y el backend comprueba la membership de cada una.
export const patientScopeSchema = z.enum(["CLINIC", "ORGANIZATION"]);
