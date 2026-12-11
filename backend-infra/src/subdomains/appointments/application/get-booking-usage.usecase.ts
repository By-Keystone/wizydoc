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
  /** `null` hasta migrar la configuración de la sede. */
  patientContact: null;
}

export class GetBookingUsageUseCase {
  constructor(
    private readonly plans: IAccountPlans,
    private readonly appointments: Pick<IAppointments, "countBookings">,
    private readonly missedBookings: Pick<IMissedBookings, "countForAccountIn">,
    private readonly now: () => Date = () => new Date(),
  ) {}

  /** El uso del mes de la cuenta de la sede: suma todas sus sedes. */
  async execute(accountId: ULID): Promise<BookingUsage> {
    const plan = await this.plans.findPlan(accountId);
    if (!plan) throw new Error("La cuenta de la sede no tiene suscripción");
    const month = clinicMonthOf(this.now());
    const [bookedThisMonth, missedThisMonth] = await Promise.all([
      this.appointments.countBookings(accountId, month),
      this.missedBookings.countForAccountIn(accountId, month),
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
      patientContact: null,
    };
  }
}
