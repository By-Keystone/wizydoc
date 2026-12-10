import type { ULID } from "ulid";
import type { DoctorTreatment } from "../../domain/doctor-name";
import type { ScheduleBlock } from "../../domain/slots";

// Lo que el portal lee de otros subdominios: la sede y sus memberships
// (`organizations`), los horarios (`doctors`) y los nombres (`users`). Cada
// lectura tiene su propio esquema y su prueba de contrato (AGENTS.md).

export interface BookingClinic {
  id: ULID;
  name: string;
  address: string;
  /** Para reservar: nunca se muestran en el portal. */
  accountId: ULID;
  organizationId: ULID;
  /** El «WhatsApp o teléfono para pacientes» de la sede, si lo agregaron. */
  patientContact: string | null;
}

export interface ClinicDoctorMembership {
  userId: ULID;
  specialties: string[];
}

export interface DoctorName {
  givenName: string;
  familyName: string;
  treatment: DoctorTreatment | null;
}

export interface IBookingDirectory {
  findClinic(clinicId: ULID): Promise<BookingClinic | undefined>;
  /** Las memberships directas `DOCTOR` de la sede. */
  findDoctorMemberships(clinicId: ULID): Promise<ClinicDoctorMembership[]>;
  /** La membership directa `DOCTOR` de un usuario en la sede. */
  findDoctorMembership(
    clinicId: ULID,
    userId: ULID,
  ): Promise<ClinicDoctorMembership | undefined>;
  /** Los usuarios con horario guardado en la sede. */
  findScheduledUserIds(clinicId: ULID): Promise<ULID[]>;
  findSchedule(
    clinicId: ULID,
    userId: ULID,
  ): Promise<ScheduleBlock[] | undefined>;
  /** `undefined` si el usuario no existe o no guardó su nombre. */
  findDoctorName(userId: ULID): Promise<DoctorName | undefined>;
}
