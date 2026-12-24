import type { ULID } from "ulid";
import type { MembershipRole } from "../../../authorization/domain/membership.entity";
import { addDays, toWallTime, wallTimeToInstant } from "../../../clinic-time";
import type { ClinicDayAppointment } from "./ports/clinic-day.port";

/** Quién pide Inicio: su usuario y el rol que resolvió la policy en la sede. */
export interface ClinicViewer {
  userId: ULID;
  role: MembershipRole;
}

/**
 * Hoy, de 00:00 a 00:00 del día siguiente en la hora de pared de la sede:
 * nunca el día del servidor, que corre en UTC.
 */
export const clinicDayOf = (now: Date): { from: Date; to: Date } => {
  const { date } = toWallTime(now);
  return {
    from: wallTimeToInstant({ date, time: "00:00" }),
    to: wallTimeToInstant({ date: addDays(date, 1), time: "00:00" }),
  };
};

/**
 * Un `DOCTOR` ve sólo sus citas; el resto de los roles, las de la sede
 * (PRODUCT.md, «Cada médico ve sólo lo suyo»). El rol ya es el mayor entre el
 * directo y el heredado: el administrador que atiende las ve todas.
 */
export const visibleTo = (
  viewer: ClinicViewer,
  appointments: ClinicDayAppointment[],
): ClinicDayAppointment[] =>
  viewer.role === "DOCTOR"
    ? appointments.filter(({ doctorUserId }) => doctorUserId === viewer.userId)
    : appointments;
