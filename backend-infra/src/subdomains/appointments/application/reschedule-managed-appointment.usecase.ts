import { z } from "zod";
import {
  addDays,
  toWallTime,
  type WallTime,
  wallTimeToInstant,
} from "../../../clinic-time";
import type { Appointment } from "../domain/appointment.entity";
import type { IAppointments } from "../domain/repository/appointment.repository";
import {
  isNewSlotFarEnough,
  rescheduleConflictOf,
} from "../domain/self-management";
import { MAX_DAYS_AHEAD } from "../domain/slots";
import type { GetDoctorSlotsUseCase } from "./get-doctor-slots.usecase";
import type {
  ManagedAppointmentView,
  ManagedAppointmentViews,
} from "./get-managed-appointment.usecase";
import type { RescheduleConflict } from "./get-reschedule-slots.usecase";
import type { ManagedAppointments } from "./managed-appointment";
import { managedWallTimeSchema } from "./managed-wall-time.schema";

export const rescheduleManagedAppointmentSchema = z.object({
  scheduledAt: managedWallTimeSchema,
  /** La hora que veía el paciente: si cambió, no se mueve a ciegas. */
  expectedScheduledAt: managedWallTimeSchema.optional(),
});

export type RescheduleOutcome =
  | { kind: "rescheduled"; view: ManagedAppointmentView }
  | { kind: "unavailable" }
  | { kind: "invalid"; message: string }
  | { kind: "conflict"; conflict: RescheduleConflict }
  | { kind: "slot-taken"; wall: WallTime };

export interface RescheduleManagedAppointmentDependencies {
  managed: Pick<ManagedAppointments, "open">;
  views: Pick<ManagedAppointmentViews, "of">;
  appointments: Pick<IAppointments, "reschedule">;
  doctorSlots: Pick<GetDoctorSlotsUseCase, "bookableBlocks" | "freeDays">;
  now?: () => Date;
}

const sameWall = (a: WallTime, b: WallTime) =>
  a.date === b.date && a.time === b.time;

/**
 * Reprogramar desde el link, una vez y con el mismo médico
 * (docs/spec/appointment-self-management).
 */
export class RescheduleManagedAppointmentUseCase {
  private readonly now: () => Date;

  constructor(private readonly deps: RescheduleManagedAppointmentDependencies) {
    this.now = deps.now ?? (() => new Date());
  }

  async execute(token: unknown, body: unknown): Promise<RescheduleOutcome> {
    const now = this.now();
    const appointment = await this.deps.managed.open(token, now);
    if (!appointment) return { kind: "unavailable" };

    const parsed = rescheduleManagedAppointmentSchema.safeParse(body);
    if (!parsed.success) {
      return { kind: "invalid", message: parsed.error.issues[0].message };
    }
    const { scheduledAt: wall, expectedScheduledAt } = parsed.data;

    if (
      expectedScheduledAt &&
      !sameWall(appointment.wall, expectedScheduledAt)
    ) {
      return { kind: "conflict", conflict: "CHANGED" };
    }
    const conflict = rescheduleConflictOf(appointment, now);
    if (conflict) return { kind: "conflict", conflict };

    // La cita ocupa su horario, así que no se ofrece; pero el índice puede
    // tardar en verla, y mover a la misma hora no es reprogramar.
    if (
      sameWall(appointment.wall, wall) ||
      !(await this.isOffered(appointment, wall, now))
    ) {
      return { kind: "slot-taken", wall };
    }

    const result = await this.deps.appointments.reschedule({
      appointment,
      wall,
    });
    if (result === "slot-taken") return { kind: "slot-taken", wall };
    if (result === "changed") return { kind: "conflict", conflict: "CHANGED" };

    const moved: Appointment = {
      ...appointment,
      wall,
      scheduledAt: wallTimeToInstant(wall),
      rescheduleCount: appointment.rescheduleCount + 1,
    };
    const view = await this.deps.views.of(moved, now);
    return view ? { kind: "rescheduled", view } : { kind: "unavailable" };
  }

  /**
   * El horario nuevo tiene que ser uno que el portal ofrece hoy para el mismo
   * médico: dentro de sus días, libre y a 12 horas o más. La cita misma ocupa
   * su horario, así que «moverla» a la misma hora tampoco se ofrece.
   */
  private async isOffered(
    appointment: Appointment,
    wall: WallTime,
    now: Date,
  ): Promise<boolean> {
    if (wall.date > addDays(toWallTime(now).date, MAX_DAYS_AHEAD)) return false;
    if (!isNewSlotFarEnough(wallTimeToInstant(wall), now)) return false;
    const { clinicId, doctorUserId } = appointment;
    const blocks = await this.deps.doctorSlots.bookableBlocks(
      clinicId,
      doctorUserId,
    );
    if (!blocks) return false;
    const days = await this.deps.doctorSlots.freeDays(
      clinicId,
      doctorUserId,
      blocks,
      wall.date,
      wall.date,
    );
    return days[wall.date]?.includes(wall.time) ?? false;
  }
}
