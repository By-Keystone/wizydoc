import type { ULID } from "ulid";
import type { AppointmentStatus } from "../../domain/appointment.entity";

export interface ClinicDayAppointment {
  id: ULID;
  doctorUserId: ULID;
  patientId: ULID;
  specialty: string;
  /** La hora de pared de la sede, `HH:mm`. */
  wallTime: string;
  scheduledAt: Date;
  durationMinutes: number;
  status: AppointmentStatus;
}

/** Los datos básicos del paciente que muestra la lista: nada más. */
export interface ClinicDayPatient {
  name: string;
  lastName: string;
  phone: string;
}

export interface IClinicDay {
  /** Las citas de la sede con inicio en `[from, to)`, ordenadas por hora. */
  findAppointments(
    clinicId: ULID,
    from: Date,
    to: Date,
  ): Promise<ClinicDayAppointment[]>;
  findPatient(patientId: ULID): Promise<ClinicDayPatient | undefined>;
  /** Cuántas memberships directas tiene la sede. */
  countMembers(clinicId: ULID): Promise<number>;
}
