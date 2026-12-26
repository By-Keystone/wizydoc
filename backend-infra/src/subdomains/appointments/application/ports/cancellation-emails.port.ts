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

export interface ICancellationEmails {
  sendToPatient(notice: PatientCancellationNotice): Promise<void>;
  sendToDoctor(notice: DoctorCancellationNotice): Promise<void>;
}
