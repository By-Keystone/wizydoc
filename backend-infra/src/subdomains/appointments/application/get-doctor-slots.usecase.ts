import type { ULID } from "ulid";
import z from "zod";
import {
  addDays,
  toWallTime,
  type WallTime,
  wallTimeToInstant,
} from "../../../clinic-time";
import { SLOT_DURATION_MINUTES } from "../domain/appointment.entity";
import type { IAppointments } from "../domain/repository/appointment.repository";
import {
  freeSlotsOf,
  MAX_DAYS_AHEAD,
  type ScheduleBlock,
} from "../domain/slots";
import type { IBookingDirectory } from "./ports/booking-directory.port";

/** El rango más largo que acepta una consulta de horarios. */
export const MAX_RANGE_DAYS = 31;
const MAX_DAYS_IN_THE_PAST = 7;
const MILLISECONDS_PER_DAY = 24 * 60 * 60 * 1000;

const daysInclusive = (from: string, to: string): number =>
  (Date.parse(to) - Date.parse(from)) / MILLISECONDS_PER_DAY + 1;

const dateKey = z.iso.date({
  error: "La fecha debe ser válida y tener formato AAAA-MM-DD",
});

const noPriorIssues = ({ issues }: { issues: unknown[] }) =>
  issues.length === 0;

/** El rango de días de la sede, `from` y `to` incluidos, desde `today`. */
export const slotsRangeSchema = (today: string) =>
  z
    .object({ from: dateKey, to: dateKey })
    .refine(({ from, to }) => from <= to, {
      error: "La fecha inicial no puede ser posterior a la final",
      when: noPriorIssues,
    })
    .refine(({ from, to }) => daysInclusive(from, to) <= MAX_RANGE_DAYS, {
      error: `El rango no puede superar ${MAX_RANGE_DAYS} días`,
      when: noPriorIssues,
    })
    .refine(({ from }) => from >= addDays(today, -MAX_DAYS_IN_THE_PAST), {
      error: `La fecha inicial no puede ser de hace más de ${MAX_DAYS_IN_THE_PAST} días`,
      when: noPriorIssues,
    })
    .refine(({ to }) => to <= addDays(today, MAX_DAYS_AHEAD), {
      error: `La fecha final no puede superar ${MAX_DAYS_AHEAD} días desde hoy`,
      when: noPriorIssues,
    });

export interface GetDoctorSlotsInput {
  clinicId: ULID;
  doctorUserId: ULID;
  from: string;
  to: string;
}

export type GetDoctorSlotsResult =
  | {
      kind: "found";
      durationMinutes: number;
      days: Record<string, string[]>;
    }
  | { kind: "invalid-range"; message: string }
  | { kind: "not-found" };

const startOf = (date: string): Date =>
  wallTimeToInstant({ date, time: "00:00" });

/**
 * Los horarios libres de un médico en una sede, día por día
 * (docs/spec/booking-portal-read/spec.md).
 */
export class GetDoctorSlotsUseCase {
  constructor(
    private readonly directory: IBookingDirectory,
    private readonly appointments: Pick<IAppointments, "findBlockingWallTimes">,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async execute(input: GetDoctorSlotsInput): Promise<GetDoctorSlotsResult> {
    const now = toWallTime(this.now());
    const range = slotsRangeSchema(now.date).safeParse(input);
    if (!range.success) {
      return {
        kind: "invalid-range",
        message: range.error.issues[0]?.message ?? "Rango inválido",
      };
    }
    const { from, to } = range.data;

    const blocks = await this.bookableBlocks(
      input.clinicId,
      input.doctorUserId,
    );
    if (!blocks) return { kind: "not-found" };
    const days = await this.freeDays(
      input.clinicId,
      input.doctorUserId,
      blocks,
      from,
      to,
    );
    return { kind: "found", durationMinutes: SLOT_DURATION_MINUTES, days };
  }

  /**
   * El horario del médico en la sede, o `undefined` si la sede no existe. Un
   * médico que no recibe reservas aquí no tiene bloques: el portal no
   * distingue «sin horarios» de «no atiende aquí». Es la misma regla que la
   * lista de médicos de la sede.
   */
  async bookableBlocks(
    clinicId: ULID,
    doctorUserId: ULID,
  ): Promise<ScheduleBlock[] | undefined> {
    const [clinic, membership, schedule, name] = await Promise.all([
      this.directory.findClinic(clinicId),
      this.directory.findDoctorMembership(clinicId, doctorUserId),
      this.directory.findSchedule(clinicId, doctorUserId),
      this.directory.findDoctorName(doctorUserId),
    ]);
    if (!clinic) return undefined;
    const receivesBookings =
      (membership?.specialties.length ?? 0) > 0 && name !== undefined;
    return receivesBookings && schedule ? schedule : [];
  }

  /** Los horarios libres de `from` a `to`, día por día, con esos bloques. */
  async freeDays(
    clinicId: ULID,
    doctorUserId: ULID,
    blocks: ScheduleBlock[],
    from: string,
    to: string,
  ): Promise<Record<string, string[]>> {
    const now = toWallTime(this.now());
    const taken =
      blocks.length > 0
        ? await this.appointments.findBlockingWallTimes(
            clinicId,
            doctorUserId,
            startOf(from),
            startOf(addDays(to, 1)),
          )
        : [];
    const takenKeys = new Set(
      taken.map(({ date, time }: WallTime) => `${date}T${time}`),
    );

    const days: Record<string, string[]> = {};
    for (let date = from; date <= to; date = addDays(date, 1)) {
      days[date] = freeSlotsOf(date, blocks, takenKeys, now);
    }
    return days;
  }
}
