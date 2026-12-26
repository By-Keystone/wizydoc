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

/** Lo de una cita del paciente que miran el alcance y las métricas. */
export interface PatientAppointment {
  clinicId: ULID;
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
  /** Todas las citas del paciente, de cualquier organización. */
  findAppointmentsOf(patientId: ULID): Promise<PatientAppointment[]>;
}
