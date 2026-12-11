import type { ULID } from "ulid";
import type { VisitorId } from "../../domain/visitor-id";

/**
 * `recorded`: sumó. `already-counted`: ese visitante ya se contó ese día en
 * la sede.
 */
export type MissedBookingOutcome = "recorded" | "already-counted";

export interface IMissedBookings {
  /** Las reservas perdidas de la sede en el día de Lima de `at`. */
  countForClinicOn(accountId: ULID, clinicId: ULID, at: Date): Promise<number>;
  /** Las reservas perdidas de la cuenta en un mes de Lima, de todas sus sedes. */
  countForAccountIn(accountId: ULID, month: string): Promise<number>;
  /** Una reserva perdida de la sede, si el visitante no se contó ese día. */
  record(input: {
    accountId: ULID;
    clinicId: ULID;
    at: Date;
    visitorId: VisitorId;
  }): Promise<MissedBookingOutcome>;
}
