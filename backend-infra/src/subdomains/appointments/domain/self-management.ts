import type { Appointment, AppointmentStatus } from "./appointment.entity";

// Las reglas de PRODUCT.md, «Política de cancelación», como en el api de
// Railway.
export const CHANGE_NOTICE_HOURS = 12;
export const MAX_RESCHEDULES = 1;

const MILLISECONDS_PER_HOUR = 60 * 60 * 1000;

/** Las que se pueden cancelar o reprogramar. */
const ACTIVE_STATUSES: readonly AppointmentStatus[] = ["PENDING", "CONFIRMED"];

export type RescheduleBlock = "DEADLINE" | "LIMIT";

type Timing = Pick<Appointment, "scheduledAt" | "status" | "rescheduleCount">;

const isAtLeastNoticeAway = (start: Date, now: Date): boolean =>
  start.getTime() - now.getTime() >=
  CHANGE_NOTICE_HOURS * MILLISECONDS_PER_HOUR;

export const hasStarted = ({ scheduledAt }: Timing, now: Date): boolean =>
  scheduledAt.getTime() <= now.getTime();

export const isActive = ({ status }: Timing): boolean =>
  ACTIVE_STATUSES.includes(status);

export const canCancel = (appointment: Timing, now: Date): boolean =>
  isActive(appointment) && isAtLeastNoticeAway(appointment.scheduledAt, now);

export const rescheduleBlockedBy = (
  appointment: Timing,
  now: Date,
): RescheduleBlock | null => {
  if (!isAtLeastNoticeAway(appointment.scheduledAt, now)) return "DEADLINE";
  if (appointment.rescheduleCount >= MAX_RESCHEDULES) return "LIMIT";
  return null;
};

/** Un horario nuevo tiene que empezar a 12 horas o más. */
export const isNewSlotFarEnough = (start: Date, now: Date): boolean =>
  isAtLeastNoticeAway(start, now);

/**
 * Por qué no se puede reprogramar, o `null`: una cita que ya no está activa
 * cambió desde que el paciente la vio; si no, el plazo o el límite.
 */
export const rescheduleConflictOf = (
  appointment: Timing,
  now: Date,
): "CHANGED" | RescheduleBlock | null =>
  isActive(appointment) ? rescheduleBlockedBy(appointment, now) : "CHANGED";
