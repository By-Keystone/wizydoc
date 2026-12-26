import type { ULID } from "ulid";

/**
 * «Tu cita ha sido cancelada», con el link, al correo que se escribió al
 * reservar. Sin nombre: el de la ficha puede ser de otra persona.
 */
export interface PatientCancellationNotice {
  to: string;
  accessToken: string;
}

/** El aviso al médico, con el motivo y el link a su panel. */
export interface DoctorCancellationNotice {
  to: string;
  /** `null` mientras no completa sus datos personales. */
  doctorName: string | null;
  clinicName: string;
  /** Ya en hora de Lima, para leer. */
  scheduledAt: string;
  specialty: string;
  reason: string;
  accountId: ULID;
  clinicId: ULID;
}

/** La cita nueva, al correo de la reserva y sin nombre, con el mismo link. */
export interface PatientRescheduleNotice {
  to: string;
  accessToken: string;
  /** Ya en hora de Lima, para leer. */
  scheduledAt: string;
  /** Para el asunto: «22/12» y «10:30». */
  dayMonth: string;
  time: string;
  durationMinutes: number;
  specialty: string;
  doctorName: string;
  clinicName: string;
  clinicAddress: string;
}

/** Antes y ahora, al médico, sin datos del paciente. */
export interface DoctorRescheduleNotice {
  to: string;
  /** `null` mientras no completa sus datos personales. */
  doctorName: string | null;
  doctorFullName: string;
  clinicName: string;
  previousScheduledAt: string;
  scheduledAt: string;
  durationMinutes: number;
  specialty: string;
  accountId: ULID;
  clinicId: ULID;
}

/** Los avisos de la autogestión: cancelar y reprogramar. */
export interface ISelfManagementEmails {
  sendToPatient(notice: PatientCancellationNotice): Promise<void>;
  sendToDoctor(notice: DoctorCancellationNotice): Promise<void>;
  sendRescheduleToPatient(notice: PatientRescheduleNotice): Promise<void>;
  sendRescheduleToDoctor(notice: DoctorRescheduleNotice): Promise<void>;
}
