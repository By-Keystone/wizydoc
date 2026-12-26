import type { ULID } from "ulid";
import type {
  AccountBookingsPk,
  AccountPk,
  AppointmentGsiSk,
  AppointmentPk,
  ClinicPk,
  NoSortKey,
  PatientDocumentPk,
  PatientPk,
  TakenSlotPk,
} from "../../../../../dynamodb/keys";
import type { AppointmentStatus } from "../../../domain/appointment.entity";
import type { CancellationReason } from "../../../domain/cancellation";
import type { DocumentType } from "../../../domain/patient.entity";

export const APPOINTMENT_ITEM_TYPE = "APPOINTMENT";
export const TAKEN_SLOT_ITEM_TYPE = "TAKEN_SLOT";
export const ACCOUNT_BOOKINGS_ITEM_TYPE = "ACCOUNT_BOOKINGS";
export const PATIENT_ITEM_TYPE = "PATIENT";
export const PATIENT_DOCUMENT_ITEM_TYPE = "PATIENT_DOCUMENT";

export interface AppointmentDynamoDBSchema {
  PK: AppointmentPk;
  SK: NoSortKey;
  ItemType: typeof APPOINTMENT_ITEM_TYPE;
  Id: ULID;
  AccountId: ULID;
  OrganizationId: ULID;
  ClinicId: ULID;
  DoctorUserId: ULID;
  PatientId: ULID;
  Specialty: string;
  WallDate: string;
  WallTime: string;
  ScheduledAt: string;
  DurationMinutes: number;
  Status: AppointmentStatus;
  BookedAt: string;
  BookingMonth: string;
  AccessSecretHash?: string;
  /** El correo escrito al reservar, para los avisos del link; sólo con link. */
  ContactEmail?: string;
  /** Falta en las citas de antes de la autogestión: vale 0. */
  RescheduleCount?: number;
  CancelledAt?: string;
  CancellationReason?: CancellationReason;
  // GSI1: la agenda de la sede. GSI2: el historial del paciente.
  GSI1PK: ClinicPk;
  GSI1SK: AppointmentGsiSk;
  GSI2PK: PatientPk;
  GSI2SK: AppointmentGsiSk;
}

export interface TakenSlotDynamoDBSchema {
  PK: TakenSlotPk;
  SK: NoSortKey;
  ItemType: typeof TAKEN_SLOT_ITEM_TYPE;
  AppointmentId: ULID;
}

// Lo escribe sólo un `ADD` condicionado; nunca se pone entero.
export interface AccountBookingsDynamoDBSchema {
  PK: AccountBookingsPk;
  SK: NoSortKey;
  ItemType: typeof ACCOUNT_BOOKINGS_ITEM_TYPE;
  AccountId: ULID;
  Month: string;
  Count: number;
  /** Los topes para los que ya salió el aviso del 80 % (booking-cap-emails). */
  WarningSentForCaps?: Set<number>;
  /** Los topes para los que ya salió el aviso del 100 %. */
  CapReachedSentForCaps?: Set<number>;
}

export interface PatientDynamoDBSchema {
  PK: PatientPk;
  SK: NoSortKey;
  ItemType: typeof PATIENT_ITEM_TYPE;
  Id: ULID;
  AccountId: ULID;
  Name: string;
  LastName: string;
  DocumentType: DocumentType;
  DocumentNumber: string;
  Phone: string;
  Email: string;
  /** Falta si la ficha la borró al editarla: la reserva siempre la escribe. */
  BirthDate?: string;
  CreatedAt: string;
  // Los que agrega la edición de la ficha (docs/spec/patient-records); una
  // ficha recién reservada no los tiene.
  Sex?: string | null;
  EmergencyContact?: string | null;
  Insurer?: string | null;
  BloodType?: string | null;
  Allergies?: string[];
  Background?: string | null;
  Medications?: string | null;
  AllergiesReviewedAt?: string | null;
  UpdatedAt?: string;
  UpdatedBy?: ULID;
  // GSI1: las fichas de la cuenta.
  GSI1PK: AccountPk;
  GSI1SK: PatientPk;
}

export interface PatientDocumentDynamoDBSchema {
  PK: PatientDocumentPk;
  SK: NoSortKey;
  ItemType: typeof PATIENT_DOCUMENT_ITEM_TYPE;
  PatientId: ULID;
}
