import {
  accountBookingsPk,
  accountPk,
  appointmentGsiSk,
  appointmentPk,
  clinicPk,
  NO_SORT_KEY,
  patientDocumentPk,
  patientPk,
  takenSlotPk,
} from "../../../../../dynamodb/keys";
import type { Appointment } from "../../../domain/appointment.entity";
import type { Patient, PatientDocument } from "../../../domain/patient.entity";
import {
  type AccountBookingsDynamoDBSchema,
  APPOINTMENT_ITEM_TYPE,
  type AppointmentDynamoDBSchema,
  PATIENT_DOCUMENT_ITEM_TYPE,
  PATIENT_ITEM_TYPE,
  type PatientDocumentDynamoDBSchema,
  type PatientDynamoDBSchema,
  TAKEN_SLOT_ITEM_TYPE,
  type TakenSlotDynamoDBSchema,
} from "./appointment.schema";

export const fromAppointmentToDynamo = (
  appointment: Appointment,
): AppointmentDynamoDBSchema => ({
  PK: appointmentPk(appointment.id),
  SK: NO_SORT_KEY,
  ItemType: APPOINTMENT_ITEM_TYPE,
  Id: appointment.id,
  AccountId: appointment.accountId,
  OrganizationId: appointment.organizationId,
  ClinicId: appointment.clinicId,
  DoctorUserId: appointment.doctorUserId,
  PatientId: appointment.patientId,
  Specialty: appointment.specialty,
  WallDate: appointment.wall.date,
  WallTime: appointment.wall.time,
  ScheduledAt: appointment.scheduledAt.toISOString(),
  DurationMinutes: appointment.durationMinutes,
  Status: appointment.status,
  BookedAt: appointment.bookedAt.toISOString(),
  BookingMonth: appointment.bookingMonth,
  ...(appointment.accessSecretHash && {
    AccessSecretHash: appointment.accessSecretHash,
  }),
  ...(appointment.contactEmail && { ContactEmail: appointment.contactEmail }),
  RescheduleCount: appointment.rescheduleCount,
  GSI1PK: clinicPk(appointment.clinicId),
  GSI1SK: appointmentGsiSk(appointment.scheduledAt, appointment.id),
  GSI2PK: patientPk(appointment.patientId),
  GSI2SK: appointmentGsiSk(appointment.scheduledAt, appointment.id),
});

export const fromDynamoToAppointment = (
  item: AppointmentDynamoDBSchema,
): Appointment => ({
  id: item.Id,
  accountId: item.AccountId,
  organizationId: item.OrganizationId,
  clinicId: item.ClinicId,
  doctorUserId: item.DoctorUserId,
  patientId: item.PatientId,
  specialty: item.Specialty,
  wall: { date: item.WallDate, time: item.WallTime },
  scheduledAt: new Date(item.ScheduledAt),
  durationMinutes: item.DurationMinutes,
  status: item.Status,
  bookedAt: new Date(item.BookedAt),
  bookingMonth: item.BookingMonth,
  ...(item.AccessSecretHash && { accessSecretHash: item.AccessSecretHash }),
  ...(item.ContactEmail && { contactEmail: item.ContactEmail }),
  rescheduleCount: item.RescheduleCount ?? 0,
  ...(item.CancelledAt && { cancelledAt: new Date(item.CancelledAt) }),
  ...(item.CancellationReason && {
    cancellationReason: item.CancellationReason,
  }),
});

export const fromTakenSlotToDynamo = (
  appointment: Appointment,
): TakenSlotDynamoDBSchema => ({
  PK: takenSlotPk(
    appointment.clinicId,
    appointment.doctorUserId,
    appointment.wall.date,
    appointment.wall.time,
  ),
  SK: NO_SORT_KEY,
  ItemType: TAKEN_SLOT_ITEM_TYPE,
  AppointmentId: appointment.id,
});

export const accountBookingsKey = ({
  accountId,
  bookingMonth,
}: Pick<Appointment, "accountId" | "bookingMonth">): Pick<
  AccountBookingsDynamoDBSchema,
  "PK" | "SK"
> => ({
  PK: accountBookingsPk(accountId, bookingMonth),
  SK: NO_SORT_KEY,
});

export const fromPatientToDynamo = (
  patient: Patient,
): PatientDynamoDBSchema => ({
  PK: patientPk(patient.id),
  SK: NO_SORT_KEY,
  ItemType: PATIENT_ITEM_TYPE,
  Id: patient.id,
  AccountId: patient.accountId,
  Name: patient.name,
  LastName: patient.lastName,
  DocumentType: patient.document.type,
  DocumentNumber: patient.document.number,
  Phone: patient.phone,
  Email: patient.email,
  BirthDate: patient.birthDate,
  CreatedAt: patient.createdAt.toISOString(),
  GSI1PK: accountPk(patient.accountId),
  GSI1SK: patientPk(patient.id),
});

export const patientDocumentKey = (
  accountId: string,
  document: PatientDocument,
): Pick<PatientDocumentDynamoDBSchema, "PK" | "SK"> => ({
  PK: patientDocumentPk(accountId, document.type, document.number),
  SK: NO_SORT_KEY,
});

export const fromPatientDocumentToDynamo = (
  patient: Patient,
): PatientDocumentDynamoDBSchema => ({
  ...patientDocumentKey(patient.accountId, patient.document),
  ItemType: PATIENT_DOCUMENT_ITEM_TYPE,
  PatientId: patient.id,
});
