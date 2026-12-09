import type { ULID } from "ulid";
import type { Appointment } from "../appointment.entity";
import type { Patient, PatientDocument } from "../patient.entity";

export interface Booking {
  appointment: Appointment;
  /** El documento de la ficha de la cita, nueva o no. */
  document: PatientDocument;
  /** La ficha nueva, si el documento no tenía una en la cuenta. */
  newPatient?: Patient;
  /** El tope del plan; `null` si no tiene. */
  monthlyCap: number | null;
}

/**
 * `conflict`: otra reserva escribió a la vez el mismo documento o el mismo
 * mes. Quien reserva lee de nuevo y reintenta.
 */
export type BookingOutcome =
  | "booked"
  | "slot-taken"
  | "cap-reached"
  | "conflict";

export interface IAppointments {
  findPatientId(
    accountId: ULID,
    document: PatientDocument,
  ): Promise<ULID | undefined>;
  /** La ficha (si es nueva), la cita, el horario y el mes, en una transacción. */
  book(booking: Booking): Promise<BookingOutcome>;
}
