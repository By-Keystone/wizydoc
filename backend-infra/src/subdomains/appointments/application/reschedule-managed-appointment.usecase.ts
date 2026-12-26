import { z } from "zod";
import {
  addDays,
  formatClinicDateTime,
  toWallTime,
  type WallTime,
  wallTimeToInstant,
} from "../../../clinic-time";
import type { Appointment } from "../domain/appointment.entity";
import { doctorDisplayName } from "../domain/doctor-name";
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
import type { IBookingDirectory } from "./ports/booking-directory.port";
import type { IOwnerContacts } from "./ports/owner-contacts.port";
import type { ISelfManagementEmails } from "./ports/self-management-emails.port";
import { NoticeSkipped, sendNotices } from "./self-management-notices";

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
  directory: Pick<IBookingDirectory, "findClinic" | "findDoctorName">;
  contacts: Pick<IOwnerContacts, "findUser">;
  emails: Pick<
    ISelfManagementEmails,
    "sendRescheduleToPatient" | "sendRescheduleToDoctor"
  >;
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
    // Abrir la cita ya comprobó que el token es un texto válido.
    await this.notify(appointment, moved, String(token));
    const view = await this.deps.views.of(moved, now);
    return view ? { kind: "rescheduled", view } : { kind: "unavailable" };
  }

  private async notify(
    previous: Appointment,
    moved: Appointment,
    accessToken: string,
  ) {
    // Las lecturas van dentro de cada aviso: la cita ya se movió, y si
    // fallan sólo se pierde el correo, no la respuesta.
    const lookups = Promise.all([
      this.deps.directory.findClinic(moved.clinicId),
      this.deps.directory.findDoctorName(moved.doctorUserId),
      this.deps.contacts.findUser(moved.doctorUserId),
    ]);
    const scheduledAt = formatClinicDateTime(moved.scheduledAt);
    const fullNameOf = (name: Awaited<typeof lookups>[1]) =>
      name ? doctorDisplayName(name) : "";
    const [, month, day] = moved.wall.date.split("-");
    await sendNotices("reschedule-managed-appointment", moved.id, [
      [
        "paciente",
        async () => {
          // Al correo de la reserva, nunca al de la ficha
          // (docs/spec/manage-link-contact-email).
          if (!moved.contactEmail) {
            throw new NoticeSkipped("falta el correo de la reserva");
          }
          const [clinic, doctorName] = await lookups;
          if (!clinic) throw new NoticeSkipped("falta la sede");
          await this.deps.emails.sendRescheduleToPatient({
            to: moved.contactEmail,
            accessToken,
            scheduledAt,
            dayMonth: `${day}/${month}`,
            time: moved.wall.time,
            durationMinutes: moved.durationMinutes,
            specialty: moved.specialty,
            doctorName: fullNameOf(doctorName),
            clinicName: clinic.name,
            clinicAddress: clinic.address,
          });
        },
      ],
      [
        "médico",
        async () => {
          const [clinic, doctorName, doctor] = await lookups;
          if (!doctor) throw new NoticeSkipped("falta el médico");
          if (!clinic) throw new NoticeSkipped("falta la sede");
          await this.deps.emails.sendRescheduleToDoctor({
            to: doctor.email,
            doctorName: doctor.givenName,
            doctorFullName: fullNameOf(doctorName),
            clinicName: clinic.name,
            previousScheduledAt: formatClinicDateTime(previous.scheduledAt),
            scheduledAt,
            durationMinutes: moved.durationMinutes,
            specialty: moved.specialty,
            accountId: moved.accountId,
            clinicId: moved.clinicId,
          });
        },
      ],
    ]);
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
