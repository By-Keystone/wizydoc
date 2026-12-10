import type { ULID } from "ulid";
import { capNoticeFor, monthNameOf, renewalDateOf } from "../domain/cap-notice";
import {
  type AccountPlan,
  monthlyCapOf,
  NEXT_PLAN,
  PLAN_NAMES,
} from "../domain/monthly-cap";
import type { IAppointments } from "../domain/repository/appointment.repository";
import type { IOwnerContacts } from "./ports/owner-contacts.port";
import type { IAppointmentEmails } from "./ports/appointment-emails.port";
import type { BookingClinic } from "./ports/booking-directory.port";

/**
 * Después de una reserva, avisa al dueño si el mes llegó al 80 % o al tope
 * (docs/spec/booking-cap-emails/spec.md). Una vez por mes y por tope: lo
 * manda la reserva que logra marcarlo.
 */
export class MonthlyCapNotifier {
  constructor(
    private readonly appointments: Pick<
      IAppointments,
      "findMonthUsage" | "markCapNoticeSent"
    >,
    private readonly owners: IOwnerContacts,
    private readonly emails: Pick<IAppointmentEmails, "sendMonthlyCapNotice">,
  ) {}

  async notifyAfterBooking({
    clinic,
    plan,
    bookingMonth,
  }: {
    clinic: BookingClinic;
    plan: AccountPlan;
    bookingMonth: string;
  }): Promise<void> {
    const cap = monthlyCapOf(plan);
    const nextPlan = NEXT_PLAN[plan];
    if (cap === null || nextPlan === null) return;

    const accountId: ULID = clinic.accountId;
    const usage = await this.appointments.findMonthUsage(
      accountId,
      bookingMonth,
    );
    const kind = capNoticeFor(usage, cap);
    if (!kind) return;

    // Sin dueño no hay a quién avisar: no se marca, por si aparece.
    const owner = await this.owners.findOwner(accountId);
    if (!owner) return;
    // Se marca antes de mandar: si el envío falla, no se reintenta (e-5).
    const marked = await this.appointments.markCapNoticeSent(
      accountId,
      bookingMonth,
      kind,
      cap,
    );
    if (!marked) return;

    await this.emails.sendMonthlyCapNotice({
      kind,
      owner,
      accountId,
      clinicId: clinic.id,
      clinicName: clinic.name,
      hasPatientContact: clinic.patientContact !== null,
      bookedCount: usage.count,
      monthlyCap: cap,
      planName: PLAN_NAMES[plan],
      monthName: monthNameOf(bookingMonth),
      renewsOn: renewalDateOf(bookingMonth),
      nextPlanName: PLAN_NAMES[nextPlan],
      nextPlanMonthlyCap: monthlyCapOf(nextPlan),
    });
  }
}
