import type { ULID } from "ulid";
import type { WallTime } from "../../../../clinic-time";
import type { Appointment } from "../appointment.entity";
import type { CancellationReason } from "../cancellation";
import type { CapNoticeKind, MonthUsage } from "../cap-notice";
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

export interface Cancellation {
  /** La cita como se leyó: se cancela sólo si sigue así. */
  appointment: Appointment;
  reason: CancellationReason;
  cancelledAt: Date;
}

export interface Reschedule {
  /** La cita como se leyó: se mueve sólo si sigue así. */
  appointment: Appointment;
  wall: WallTime;
}

export interface IAppointments {
  /**
   * Mueve la cita, libera su horario y toma el nuevo, en una transacción, y
   * suma una reprogramación. `"slot-taken"` si el horario nuevo ya está
   * tomado; `"changed"` si la cita ya no está como se leyó.
   */
  reschedule(
    reschedule: Reschedule,
  ): Promise<"rescheduled" | "slot-taken" | "changed">;
  /**
   * Cancela y libera el horario, en una transacción. `"changed"` si la cita ya
   * no está activa o se movió desde que se leyó.
   */
  cancel(cancellation: Cancellation): Promise<"cancelled" | "changed">;
  /** La cita por su id, con lectura consistente: el link la lee recién creada. */
  findById(appointmentId: ULID): Promise<Appointment | undefined>;
  findPatientId(
    accountId: ULID,
    document: PatientDocument,
  ): Promise<ULID | undefined>;
  /**
   * La hora de pared de las citas del médico en la sede que ocupan su
   * horario, con inicio en `[from, to)`.
   */
  findBlockingWallTimes(
    clinicId: ULID,
    doctorUserId: ULID,
    from: Date,
    to: Date,
  ): Promise<WallTime[]>;
  /** Las reservas de la cuenta en un mes de Lima (`AAAA-MM`). */
  countBookings(accountId: ULID, month: string): Promise<number>;
  /** La ficha (si es nueva), la cita, el horario y el mes, en una transacción. */
  book(booking: Booking): Promise<BookingOutcome>;
  /** Las reservas del mes y los avisos que ya salieron, con lectura consistente. */
  findMonthUsage(accountId: ULID, month: string): Promise<MonthUsage>;
  /**
   * Marca el aviso como enviado para ese tope en el mes. `false` si ya
   * estaba marcado: otra reserva lo manda.
   */
  markCapNoticeSent(
    accountId: ULID,
    month: string,
    kind: CapNoticeKind,
    cap: number,
  ): Promise<boolean>;
}
