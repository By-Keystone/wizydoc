import type { ULID } from "ulid";
import { clinicMonthOf } from "../../../clinic-time";
import {
  type AccountPlan,
  monthlyCapOf,
  NEXT_PLAN,
  renewalDayOf,
} from "../domain/monthly-cap";
import type { IAppointments } from "../domain/repository/appointment.repository";
import type { IAccountPlans } from "./ports/account-plans.port";
import type { IBookingDirectory } from "./ports/booking-directory.port";
import type { IMissedBookings } from "./ports/missed-bookings.port";

/** La tarjeta de uso de Inicio de la sede (docs/spec/clinic-booking-usage). */
export interface BookingUsage {
  plan: AccountPlan;
  monthlyCap: number | null;
  month: string;
  renewsOn: string;
  bookedThisMonth: number;
  missedThisMonth: number;
  nextPlan: { plan: AccountPlan; monthlyCap: number | null } | null;
  /** El número de la sede para sus pacientes (clinic-patient-contact). */
  patientContact: string | null;
}

export class GetBookingUsageUseCase {
  constructor(
    private readonly plans: IAccountPlans,
    private readonly appointments: Pick<IAppointments, "countBookings">,
    private readonly missedBookings: Pick<IMissedBookings, "countForAccountIn">,
    private readonly directory: Pick<IBookingDirectory, "findClinic">,
    private readonly now: () => Date = () => new Date(),
  ) {}

  /**
   * El uso del mes de la cuenta de la sede, que suma todas sus sedes, con el
   * número de esa sede para sus pacientes.
   */
  async execute(accountId: ULID, clinicId: ULID): Promise<BookingUsage> {
    const plan = await this.plans.findPlan(accountId);
    if (!plan) throw new Error("La cuenta de la sede no tiene suscripción");
    const month = clinicMonthOf(this.now());
    const [bookedThisMonth, missedThisMonth, clinic] = await Promise.all([
      this.appointments.countBookings(accountId, month),
      this.missedBookings.countForAccountIn(accountId, month),
      this.directory.findClinic(clinicId),
    ]);
    const nextPlan = NEXT_PLAN[plan];
    return {
      plan,
      monthlyCap: monthlyCapOf(plan),
      month,
      renewsOn: renewalDayOf(month),
      bookedThisMonth,
      missedThisMonth,
      nextPlan: nextPlan && {
        plan: nextPlan,
        monthlyCap: monthlyCapOf(nextPlan),
      },
      patientContact: clinic?.patientContact ?? null,
    };
  }
}
