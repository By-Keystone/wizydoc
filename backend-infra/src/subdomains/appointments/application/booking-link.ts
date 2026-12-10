import type { ULID } from "ulid";
import { clinicMonthOf } from "../../../clinic-time";
import { monthlyCapOf } from "../domain/monthly-cap";
import type { IAppointments } from "../domain/repository/appointment.repository";
import type { IAccountPlans } from "./ports/account-plans.port";

/**
 * Si el link de reservas de la cuenta está cerrado: llegó al tope de su plan
 * en el mes de Lima en curso (docs/spec/booking-closed-link/spec.md). Cerrado,
 * vale para todas las sedes de la cuenta.
 */
export class BookingLink {
  constructor(
    private readonly plans: IAccountPlans,
    private readonly appointments: Pick<IAppointments, "countBookings">,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async isClosed(accountId: ULID): Promise<boolean> {
    const plan = await this.plans.findPlan(accountId);
    if (!plan) throw new Error("La cuenta de la sede no tiene suscripción");
    const cap = monthlyCapOf(plan);
    if (cap === null) return false;
    const booked = await this.appointments.countBookings(
      accountId,
      clinicMonthOf(this.now()),
    );
    return booked >= cap;
  }
}
