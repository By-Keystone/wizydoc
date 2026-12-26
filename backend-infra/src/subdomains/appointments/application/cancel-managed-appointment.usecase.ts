import { z } from "zod";
import { formatClinicDateTime } from "../../../clinic-time";
import { errorName } from "../../../errors";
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
import { managedWallTimeSchema } from "./managed-wall-time.schema";
import type { IBookingDirectory } from "./ports/booking-directory.port";
import type { ICancellationEmails } from "./ports/cancellation-emails.port";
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
  emails: ICancellationEmails;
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

  /**
   * Cada aviso por su lado: si falla el del paciente, el médico igual se
   * entera. La cita ya quedó cancelada, así que un error aquí no cambia la
   * respuesta; sólo se registra cuál falló y el nombre del error.
   */
  private async notify(
    appointment: Appointment,
    reason: CancellationReason,
    accessToken: string,
  ) {
    const notices = [
      ["paciente", this.notifyPatient(appointment, accessToken)],
      ["médico", this.notifyDoctor(appointment, reason)],
    ] as const;
    const deliveries = await Promise.allSettled(
      notices.map(([, sent]) => sent),
    );
    deliveries.forEach((delivery, index) => {
      if (delivery.status === "rejected") {
        console.error(
          "[cancel-managed-appointment] falló el aviso:",
          notices[index][0],
          errorName(delivery.reason),
          { appointmentId: appointment.id },
        );
      }
    });
  }

  private skipped(appointment: Appointment, notice: string, missing: string) {
    console.error("[cancel-managed-appointment] sin aviso:", notice, missing, {
      appointmentId: appointment.id,
    });
  }

  // Al correo que se escribió al reservar, que ya recibió este link en la
  // confirmación. El de la ficha lo pudo escribir otra persona con el mismo
  // documento (docs/spec/manage-link-contact-email).
  private async notifyPatient(appointment: Appointment, accessToken: string) {
    if (!appointment.contactEmail) {
      this.skipped(appointment, "paciente", "falta el correo de la reserva");
      return;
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
    if (!doctor || !clinic) {
      this.skipped(
        appointment,
        "médico",
        doctor ? "falta la sede" : "falta el médico",
      );
      return;
    }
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
