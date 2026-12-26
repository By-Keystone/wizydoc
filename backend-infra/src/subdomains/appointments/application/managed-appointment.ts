import type { Appointment } from "../domain/appointment.entity";
import {
  matchesSecretHash,
  readAccessToken,
} from "../domain/appointment-access";
import { includesSelfManagement } from "../domain/plan-features";
import type { IAppointments } from "../domain/repository/appointment.repository";
import { hasStarted } from "../domain/self-management";
import type { IAccountPlans } from "./ports/account-plans.port";

/**
 * La cita de un link de autogestión, o `undefined` si el link no sirve: un
 * token roto o de otra cita, una cita que ya empezó, o una cuenta cuyo plan ya
 * no incluye la autogestión. Las cuatro responden lo mismo, para no revelar
 * cuál fue (docs/spec/appointment-self-management).
 */
export class ManagedAppointments {
  constructor(
    private readonly appointments: Pick<IAppointments, "findById">,
    private readonly plans: IAccountPlans,
  ) {}

  async open(token: unknown, now: Date): Promise<Appointment | undefined> {
    const read = readAccessToken(token);
    if (!read) return undefined;
    const appointment = await this.appointments.findById(read.appointmentId);
    if (
      !appointment ||
      !matchesSecretHash(appointment.accessSecretHash, read.secretHash) ||
      hasStarted(appointment, now)
    ) {
      return undefined;
    }
    // Al bajar a Gratis, los links ya enviados dejan de servir (PRODUCT.md).
    const plan = await this.plans.findPlan(appointment.accountId);
    return plan && includesSelfManagement(plan) ? appointment : undefined;
  }
}
