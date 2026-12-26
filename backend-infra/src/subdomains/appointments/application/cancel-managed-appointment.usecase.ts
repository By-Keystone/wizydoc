import { z } from "zod";
import type { Appointment } from "../domain/appointment.entity";
import { CANCELLATION_REASONS } from "../domain/cancellation";
import type { IAppointments } from "../domain/repository/appointment.repository";
import { canCancel, isActive } from "../domain/self-management";
import type {
  ManagedAppointmentView,
  ManagedAppointmentViews,
} from "./get-managed-appointment.usecase";
import type { ManagedAppointments } from "./managed-appointment";
import { managedWallTimeSchema } from "./managed-wall-time.schema";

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
    // Sin la sede la vista no se arma y responde que el link no sirve, como
    // el api de Railway, aunque la cita ya quedó cancelada: sólo pasa si
    // WizyDoc borró la sede a mano.
    const view = await this.deps.views.of(cancelled, now);
    return view ? { kind: "cancelled", view } : { kind: "unavailable" };
  }
}
