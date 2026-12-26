import { toWallTime, wallTimeToInstant, addDays } from "../../../clinic-time";
import {
  isNewSlotFarEnough,
  rescheduleConflictOf,
} from "../domain/self-management";
import { MAX_DAYS_AHEAD } from "../domain/slots";
import { SLOT_DURATION_MINUTES } from "../domain/appointment.entity";
import {
  type GetDoctorSlotsUseCase,
  MAX_RANGE_DAYS,
  slotsRangeSchema,
} from "./get-doctor-slots.usecase";
import type { ManagedAppointments } from "./managed-appointment";

export type RescheduleConflict = "CHANGED" | "DEADLINE" | "LIMIT";

export type RescheduleSlotsOutcome =
  | { kind: "found"; durationMinutes: number; days: Record<string, string[]> }
  | { kind: "unavailable" }
  | { kind: "invalid"; message: string }
  | { kind: "conflict"; conflict: RescheduleConflict };

export type HasSlotsOutcome =
  | { kind: "found"; hasSlots: boolean }
  | { kind: "unavailable" }
  | { kind: "conflict"; conflict: RescheduleConflict };

const isFarEnough = (date: string, time: string, now: Date) =>
  isNewSlotFarEnough(wallTimeToInstant({ date, time }), now);

/**
 * Los horarios para reprogramar desde el link: los libres del mismo médico en
 * la sede, como en el portal, sin los que empiezan en menos de 12 horas.
 */
export class GetRescheduleSlotsUseCase {
  constructor(
    private readonly managed: Pick<ManagedAppointments, "open">,
    private readonly doctorSlots: Pick<
      GetDoctorSlotsUseCase,
      "bookableBlocks" | "freeDays"
    >,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async slots(token: unknown, range: unknown): Promise<RescheduleSlotsOutcome> {
    const now = this.now();
    const appointment = await this.managed.open(token, now);
    if (!appointment) return { kind: "unavailable" };
    // El rango, antes que el estado, como el api de Railway; y los dos antes
    // de leer horarios, para que un link que ya no reprograma no cueste más.
    const parsed = slotsRangeSchema(toWallTime(now).date).safeParse(range);
    if (!parsed.success) {
      return {
        kind: "invalid",
        message: parsed.error.issues[0]?.message ?? "Rango inválido",
      };
    }
    const conflict = rescheduleConflictOf(appointment, now);
    if (conflict) return { kind: "conflict", conflict };

    const { clinicId, doctorUserId } = appointment;
    const blocks = await this.doctorSlots.bookableBlocks(
      clinicId,
      doctorUserId,
    );
    if (!blocks) return { kind: "unavailable" };
    const free = await this.doctorSlots.freeDays(
      clinicId,
      doctorUserId,
      blocks,
      parsed.data.from,
      parsed.data.to,
    );
    const days = Object.fromEntries(
      Object.entries(free).map(([date, times]) => [
        date,
        times.filter((time) => isFarEnough(date, time, now)),
      ]),
    );
    return { kind: "found", durationMinutes: SLOT_DURATION_MINUTES, days };
  }

  /**
   * Si queda algún horario a 12 horas o más dentro de los días del portal. Lee
   * el horario del médico una vez; sin horario, no consulta citas. Después
   * busca las citas que ocupan de a 31 días y para en el primer horario libre.
   */
  async hasSlots(token: unknown): Promise<HasSlotsOutcome> {
    const now = this.now();
    const appointment = await this.managed.open(token, now);
    if (!appointment) return { kind: "unavailable" };
    const conflict = rescheduleConflictOf(appointment, now);
    if (conflict) return { kind: "conflict", conflict };

    const { clinicId, doctorUserId } = appointment;
    const blocks = await this.doctorSlots.bookableBlocks(
      clinicId,
      doctorUserId,
    );
    if (!blocks) return { kind: "unavailable" };
    if (blocks.length === 0) return { kind: "found", hasSlots: false };

    const today = toWallTime(now).date;
    const last = addDays(today, MAX_DAYS_AHEAD);
    for (let from = today; from <= last; from = addDays(from, MAX_RANGE_DAYS)) {
      const to = addDays(from, MAX_RANGE_DAYS - 1);
      const free = await this.doctorSlots.freeDays(
        clinicId,
        doctorUserId,
        blocks,
        from,
        to < last ? to : last,
      );
      const found = Object.entries(free).some(([date, times]) =>
        times.some((time) => isFarEnough(date, time, now)),
      );
      if (found) return { kind: "found", hasSlots: true };
    }
    return { kind: "found", hasSlots: false };
  }
}
