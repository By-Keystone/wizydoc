import type { ULID } from "ulid";
import { includesClinicMetrics } from "../domain/plan-features";
import { type ClinicViewer, clinicDayOf, visibleTo } from "./clinic-today";
import type { IAccountPlans } from "./ports/account-plans.port";
import type { IBookingDirectory } from "./ports/booking-directory.port";
import type { IClinicDay } from "./ports/clinic-day.port";

export interface ClinicMetrics {
  appointments: number;
  /** Sólo para `ADMIN`. */
  doctors?: number;
  /** Sólo para `ADMIN`. */
  memberships?: number;
}

export type ClinicMetricsResult =
  | { kind: "metrics"; metrics: ClinicMetrics }
  | { kind: "not-in-plan" };

/** Las métricas de Inicio de la sede (docs/spec/clinic-today). */
export class GetClinicMetricsUseCase {
  constructor(
    private readonly plans: IAccountPlans,
    private readonly clinicDay: Pick<
      IClinicDay,
      "findAppointments" | "countMembers"
    >,
    private readonly directory: Pick<
      IBookingDirectory,
      "findScheduledUserIds" | "findDoctorMemberships"
    >,
    private readonly now: () => Date = () => new Date(),
  ) {}

  /**
   * Los `DOCTOR` directos de la sede con horario, como el portal y el resumen
   * de la organización: un médico sin horario todavía no recibe citas, y un
   * horario sin su membership `DOCTOR` no es de un médico de la sede.
   */
  private async countScheduledDoctors(clinicId: ULID): Promise<number> {
    const [doctors, scheduled] = await Promise.all([
      this.directory.findDoctorMemberships(clinicId),
      this.directory.findScheduledUserIds(clinicId),
    ]);
    const scheduledIds = new Set(scheduled);
    return doctors.filter(({ userId }) => scheduledIds.has(userId)).length;
  }

  async execute(
    accountId: ULID,
    clinicId: ULID,
    viewer: ClinicViewer,
  ): Promise<ClinicMetricsResult> {
    // Antes de leer la sede: sin el plan, la respuesta no dice nada de ella.
    const plan = await this.plans.findPlan(accountId);
    if (!plan) throw new Error("La cuenta de la sede no tiene suscripción");
    if (!includesClinicMetrics(plan)) return { kind: "not-in-plan" };

    const { from, to } = clinicDayOf(this.now());
    const isAdmin = viewer.role === "ADMIN";
    const [appointments, doctors, memberships] = await Promise.all([
      this.clinicDay.findAppointments(clinicId, from, to),
      isAdmin ? this.countScheduledDoctors(clinicId) : undefined,
      isAdmin ? this.clinicDay.countMembers(clinicId) : undefined,
    ]);

    return {
      kind: "metrics",
      metrics: {
        appointments: visibleTo(viewer, appointments).length,
        ...(doctors !== undefined && { doctors }),
        ...(memberships !== undefined && { memberships }),
      },
    };
  }
}
