import type { AppointmentStatus } from "./appointment.entity";

export interface AppointmentForMetrics {
  scheduledAt: Date;
  status: AppointmentStatus;
}

export interface PatientMetrics {
  totalAppointments: number;
  completedCount: number;
  noShowCount: number;
  firstVisitAt: Date | null;
  lastVisitAt: Date | null;
  nextAppointmentAt: Date | null;
}

const UPCOMING: readonly AppointmentStatus[] = ["PENDING", "CONFIRMED"];

const byDateAscending = (a: Date, b: Date) => a.getTime() - b.getTime();

/**
 * Las métricas de un paciente con sus citas, como el api de Railway. Una cita
 * cancelada o a la que no vino no es una visita: la primera y la última
 * cuentan sólo las atendidas.
 */
export const buildPatientMetrics = (
  appointments: readonly AppointmentForMetrics[],
  now: Date,
): PatientMetrics => {
  const visits = appointments
    .filter(({ status }) => status === "COMPLETED")
    .map(({ scheduledAt }) => scheduledAt)
    .sort(byDateAscending);
  const upcoming = appointments
    .filter(
      ({ status, scheduledAt }) =>
        UPCOMING.includes(status) && scheduledAt > now,
    )
    .map(({ scheduledAt }) => scheduledAt)
    .sort(byDateAscending);
  return {
    totalAppointments: appointments.length,
    completedCount: visits.length,
    noShowCount: appointments.filter(({ status }) => status === "NO_SHOW")
      .length,
    firstVisitAt: visits.at(0) ?? null,
    lastVisitAt: visits.at(-1) ?? null,
    nextAppointmentAt: upcoming.at(0) ?? null,
  };
};
