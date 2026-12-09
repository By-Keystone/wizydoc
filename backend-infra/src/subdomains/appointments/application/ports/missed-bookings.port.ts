import type { ULID } from "ulid";

export interface IMissedBookings {
  /** Las reservas perdidas de la sede en el día de Lima de `at`. */
  countForClinicOn(accountId: ULID, clinicId: ULID, at: Date): Promise<number>;
  /**
   * La reserva perdida número `numberInDay` (desde 0) de la sede ese día.
   * `false` si otra visita ya tomó ese número.
   */
  record(
    accountId: ULID,
    clinicId: ULID,
    at: Date,
    numberInDay: number,
  ): Promise<boolean>;
}
