import type { ULID } from "ulid";
import type { AppointmentStatus } from "../appointment.entity";
import type { DocumentType } from "../patient.entity";

/** Lo de la ficha que muestra la lista. */
export interface PatientSummary {
  id: ULID;
  name: string;
  lastName: string;
  email: string;
  phone: string;
  documentType: DocumentType;
  documentNumber: string;
  birthDate: string;
}

/** La ficha entera: la de la lista, la cuenta y los datos que se editan. */
export interface PatientRecord extends PatientSummary {
  accountId: ULID;
  sex: string | null;
  emergencyContact: string | null;
  insurer: string | null;
  bloodType: string | null;
  allergies: string[];
  background: string | null;
  medications: string | null;
  /** Con fecha, alguien le preguntó al paciente por sus alergias. */
  allergiesReviewedAt: Date | null;
  /** La última edición, o la creación si nunca se editó. */
  updatedAt: Date;
  updatedBy: ULID | null;
}

/** Una cita del paciente: el alcance, las métricas y el historial. */
export interface PatientAppointment {
  id: ULID;
  clinicId: ULID;
  doctorUserId: ULID;
  specialty: string;
  durationMinutes: number;
  organizationId: ULID;
  status: AppointmentStatus;
  scheduledAt: Date;
}

/** Las lecturas de las páginas de pacientes (docs/spec/patient-records). */
export interface IPatientRecords {
  /**
   * Las fichas de la cuenta, de la más nueva a la más antigua, desde la
   * anterior a `before`. Se leen de a poco: quien recorre para cuando tiene
   * suficientes.
   */
  accountPatients(
    accountId: ULID,
    before?: ULID,
  ): AsyncIterable<PatientSummary>;
  /** La ficha por su id, de la cuenta que sea: quien la lee compara. */
  findPatient(patientId: ULID): Promise<PatientRecord | undefined>;
  /** Todas las citas del paciente, de cualquier organización. */
  findAppointmentsOf(patientId: ULID): Promise<PatientAppointment[]>;
}
