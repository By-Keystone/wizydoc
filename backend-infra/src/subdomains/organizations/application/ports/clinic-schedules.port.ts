import type { ULID } from "ulid";

// El horario lo escribe `doctors`; `organizations` sólo lee quién tiene uno en
// cada sede, para contar médicos (AGENTS.md, «Estructura»).
export interface IClinicSchedules {
  /** Los usuarios con horario guardado en la sede. */
  findScheduledUserIds(clinicId: ULID): Promise<ULID[]>;
}
