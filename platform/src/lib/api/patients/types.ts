import type { AppointmentStatus } from "@/lib/api/appointments/types";

export type Patient = {
  id: string;
  name: string;
  lastName: string;
  email: string;
  phone: string;
  documentType: string;
  documentNumber: string;
  birthDate: string | null;
};

/** Fechas en ISO: viajan como string por JSON. */
export type PatientMetrics = {
  totalAppointments: number;
  completedCount: number;
  noShowCount: number;
  firstVisitAt: string | null;
  lastVisitAt: string | null;
  nextAppointmentAt: string | null;
};

/** De dónde son los pacientes de una página: una sede o una organización. */
export type PatientScope = "CLINIC" | "ORGANIZATION";

/**
 * Lo que manda el formulario de la ficha; los datos de salud, sólo si los
 * pintó. La action lo asigna desde su schema: si no coinciden, no compila.
 */
export type PatientRecordChange = {
  name: string;
  lastName: string;
  phone: string;
  email: string;
  birthDate: string | null;
  sex: string | null;
  emergencyContact: string | null;
  insurer: string | null;
  bloodType?: string | null;
  allergies?: string[];
  background?: string | null;
  medications?: string | null;
  allergiesReviewed?: boolean;
};

export const SEARCH_MIN_CHARACTERS = 2;
export const SEARCH_MAX_CHARACTERS = 80;

export type PatientListEntry = Patient & PatientMetrics;

export type PatientsPage = {
  patients: PatientListEntry[];
  hasMore: boolean;
  nextFrom: string | null;
};

export type PatientRecord = Patient & {
  sex: string | null;
  emergencyContact: string | null;
  insurer: string | null;
  bloodType: string | null;
  allergies: string[];
  background: string | null;
  medications: string | null;
  /**
   * Con fecha, alguien le preguntó al paciente por sus alergias. En `null` la
   * lista vacía solo significa que nadie lo ha preguntado todavía.
   */
  allergiesReviewedAt: string | null;
  updatedAt: string;
  updatedBy: string | null;
};

export type AppointmentHistoryEntry = {
  id: string;
  scheduledAt: string;
  status: AppointmentStatus;
  specialty: string;
  durationMinutes: number;
  clinicName: string;
  doctorName: string;
};

export type PatientDetail = {
  patient: PatientRecord;
  history: AppointmentHistoryEntry[];
  metrics: PatientMetrics;
};
