import { type ULID, ulid } from "ulid";
import {
  clinicMonthOf,
  type WallTime,
  wallTimeSchema,
  wallTimeToInstant,
} from "../../../clinic-time";
import type { CancellationReason } from "./cancellation";

export const APPOINTMENT_STATUSES = [
  "PENDING",
  "CONFIRMED",
  "CANCELLED",
  "COMPLETED",
  "NO_SHOW",
] as const;
export type AppointmentStatus = (typeof APPOINTMENT_STATUSES)[number];

/** Los estados que ocupan el horario del médico. */
export const BLOCKING_STATUSES: readonly AppointmentStatus[] = [
  "PENDING",
  "CONFIRMED",
  "COMPLETED",
];

/** Cada bloque del horario del médico dura esto, como en el api de Railway. */
export const SLOT_DURATION_MINUTES = 30;

export interface Appointment {
  id: ULID;
  accountId: ULID;
  organizationId: ULID;
  clinicId: ULID;
  /** El médico es su usuario en la sede: no hay un perfil aparte. */
  doctorUserId: ULID;
  patientId: ULID;
  /** El nombre de la especialidad, como lo eligió el médico. */
  specialty: string;
  /** La hora de pared de la sede en que empieza. */
  wall: WallTime;
  /** El instante que corresponde a `wall` en la zona de la sede. */
  scheduledAt: Date;
  durationMinutes: number;
  status: AppointmentStatus;
  bookedAt: Date;
  /** El mes de Lima en que se reservó (`AAAA-MM`): el que cuenta el tope. */
  bookingMonth: string;
  /**
   * El hash del secreto del link de autogestión; sólo en planes de pago
   * (docs/spec/appointment-self-management).
   */
  accessSecretHash?: string;
  /**
   * El correo que se escribió al reservar, junto con el link: los avisos de
   * la autogestión van ahí, nunca al de la ficha
   * (docs/spec/manage-link-contact-email).
   */
  contactEmail?: string;
  /** Cuántas veces la reprogramó el paciente: 0 o 1. */
  rescheduleCount: number;
  /** Cuándo y por qué la canceló el paciente desde el link. */
  cancelledAt?: Date;
  cancellationReason?: CancellationReason;
}

export interface NewAppointmentInput {
  accountId: ULID;
  organizationId: ULID;
  clinicId: ULID;
  doctorUserId: ULID;
  patientId: ULID;
  specialty: string;
  wall: WallTime;
  accessSecretHash?: string;
  contactEmail?: string;
}

/**
 * Una cita recién reservada: nace pendiente. Una hora de pared que no existe
 * es un error de quien llama, que valida antes la entrada.
 */
export const createAppointment = (
  input: NewAppointmentInput,
  now: Date,
): Appointment => ({
  ...input,
  wall: wallTimeSchema.parse(input.wall),
  id: ulid(now.getTime()),
  scheduledAt: wallTimeToInstant(input.wall),
  durationMinutes: SLOT_DURATION_MINUTES,
  status: "PENDING",
  bookedAt: now,
  bookingMonth: clinicMonthOf(now),
  rescheduleCount: 0,
});
