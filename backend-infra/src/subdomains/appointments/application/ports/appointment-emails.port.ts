import type { ULID } from "ulid";
import type { CapNoticeKind } from "../../domain/cap-notice";
import type { OwnerContact } from "./owner-contacts.port";

export interface AppointmentConfirmation {
  to: string;
  patientName: string;
  doctorName: string;
  specialty: string;
  clinicName: string;
  clinicAddress: string;
  /** Ya en hora de Lima, para leer. */
  scheduledAt: string;
  /**
   * El token del link de autogestión; sólo en planes de pago. Sin él, el
   * correo sale sin «Gestionar mi cita».
   */
  accessToken?: string;
}

/**
 * El aviso al dueño al 80 % o al 100 % del tope
 * (docs/spec/booking-cap-emails). Sin datos de pacientes.
 */
export interface MonthlyCapNotice {
  kind: CapNoticeKind;
  owner: OwnerContact;
  accountId: ULID;
  clinicId: ULID;
  clinicName: string;
  hasPatientContact: boolean;
  bookedCount: number;
  monthlyCap: number;
  planName: string;
  /** «diciembre». */
  monthName: string;
  /** «1 de enero». */
  renewsOn: string;
  nextPlanName: string;
  /** `null` si el plan siguiente es a medida (Red). */
  nextPlanMonthlyCap: number | null;
}

export interface IAppointmentEmails {
  sendConfirmation(confirmation: AppointmentConfirmation): Promise<void>;
  sendMonthlyCapNotice(notice: MonthlyCapNotice): Promise<void>;
}
