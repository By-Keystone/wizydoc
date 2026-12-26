import { z } from "zod";
import { formatClinicDateTime } from "../../../clinic-time";
import type { Appointment } from "../domain/appointment.entity";
import {
  CANCELLATION_REASON_LABELS,
  CANCELLATION_REASONS,
  type CancellationReason,
} from "../domain/cancellation";
import type { IAppointments } from "../domain/repository/appointment.repository";
import { canCancel, isActive } from "../domain/self-management";
import type {
  ManagedAppointmentView,
  ManagedAppointmentViews,
} from "./get-managed-appointment.usecase";
import type { ManagedAppointments } from "./managed-appointment";
import { NoticeSkipped, sendNotices } from "./self-management-notices";
import { managedWallTimeSchema } from "./managed-wall-time.schema";
import type { IBookingDirectory } from "./ports/booking-directory.port";
import type { ISelfManagementEmails } from "./ports/self-management-emails.port";
import type { IOwnerContacts } from "./ports/owner-contacts.port";

export const cancelManagedAppointmentSchema = z.object({
  reason: z.enum(CANCELLATION_REASONS, {
    error: "Indica el motivo de la cancelación.",
  }),
  /** La hora que veía el paciente: si cambió, no se cancela a ciegas. */
  expectedScheduledAt: managedWallTimeSchema.optional(),
});

export type CancelOutcome =
  | { kind: "cancelled"; view: ManagedAppointmentView }
  | { kind: "unavailable" }
  | { kind: "invalid"; message: string }
  | { kind: "not-allowed" }
  | { kind: "changed" };

export interface CancelManagedAppointmentDependencies {
  managed: Pick<ManagedAppointments, "open">;
  views: Pick<ManagedAppointmentViews, "of">;
  appointments: Pick<IAppointments, "cancel">;
  directory: Pick<IBookingDirectory, "findClinic">;
  contacts: Pick<IOwnerContacts, "findUser">;
  emails: Pick<ISelfManagementEmails, "sendToPatient" | "sendToDoctor">;
  now?: () => Date;
}

const sameWall = (appointment: Appointment, expected: Appointment["wall"]) =>
  appointment.wall.date === expected.date &&
  appointment.wall.time === expected.time;

/** Cancelar desde el link (docs/spec/appointment-self-management). */
export class CancelManagedAppointmentUseCase {
  private readonly now: () => Date;

  constructor(private readonly deps: CancelManagedAppointmentDependencies) {
    this.now = deps.now ?? (() => new Date());
  }

  async execute(token: unknown, body: unknown): Promise<CancelOutcome> {
    const now = this.now();
    const appointment = await this.deps.managed.open(token, now);
    if (!appointment) return { kind: "unavailable" };

    const parsed = cancelManagedAppointmentSchema.safeParse(body);
    if (!parsed.success) {
      return { kind: "invalid", message: parsed.error.issues[0].message };
    }
    const { reason, expectedScheduledAt } = parsed.data;

    // Ya cancelada o movida desde otra pestaña: que recargue y vea cómo quedó.
    if (
      !isActive(appointment) ||
      (expectedScheduledAt && !sameWall(appointment, expectedScheduledAt))
    ) {
      return { kind: "changed" };
    }
    if (!canCancel(appointment, now)) return { kind: "not-allowed" };

    const result = await this.deps.appointments.cancel({
      appointment,
      reason,
      cancelledAt: now,
    });
    if (result === "changed") return { kind: "changed" };

    const cancelled: Appointment = {
      ...appointment,
      status: "CANCELLED",
      cancelledAt: now,
      cancellationReason: reason,
    };
    // Abrir la cita ya comprobó que el token es un texto válido.
    await this.notify(cancelled, reason, String(token));
    // Sin la sede la vista no se arma y responde que el link no sirve, como
    // el api de Railway, aunque la cita ya quedó cancelada: sólo pasa si
    // WizyDoc borró la sede a mano.
    const view = await this.deps.views.of(cancelled, now);
    return view ? { kind: "cancelled", view } : { kind: "unavailable" };
  }

  private notify(
    appointment: Appointment,
    reason: CancellationReason,
    accessToken: string,
  ) {
    return sendNotices("cancel-managed-appointment", appointment.id, [
      ["paciente", () => this.notifyPatient(appointment, accessToken)],
      ["médico", () => this.notifyDoctor(appointment, reason)],
    ]);
  }

  // Al correo que se escribió al reservar, que ya recibió este link en la
  // confirmación. El de la ficha lo pudo escribir otra persona con el mismo
  // documento (docs/spec/manage-link-contact-email).
  private async notifyPatient(appointment: Appointment, accessToken: string) {
    if (!appointment.contactEmail) {
      throw new NoticeSkipped("falta el correo de la reserva");
    }
    await this.deps.emails.sendToPatient({
      to: appointment.contactEmail,
      accessToken,
    });
  }

  private async notifyDoctor(
    appointment: Appointment,
    reason: CancellationReason,
  ) {
    const [doctor, clinic] = await Promise.all([
      this.deps.contacts.findUser(appointment.doctorUserId),
      this.deps.directory.findClinic(appointment.clinicId),
    ]);
    if (!doctor) throw new NoticeSkipped("falta el médico");
    if (!clinic) throw new NoticeSkipped("falta la sede");
    await this.deps.emails.sendToDoctor({
      to: doctor.email,
      doctorName: doctor.givenName,
      clinicName: clinic.name,
      scheduledAt: formatClinicDateTime(appointment.scheduledAt),
      specialty: appointment.specialty,
      reason: CANCELLATION_REASON_LABELS[reason],
      accountId: appointment.accountId,
      clinicId: appointment.clinicId,
    });
  }
}
