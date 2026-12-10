import type { ULID } from "ulid";
import type { VisitorId } from "../domain/visitor-id";
import type { IMissedBookings } from "./ports/missed-bookings.port";

// Contra el abuso: un script que cambia de visitante en cada pedido. Muy por
// encima de lo que recibe un consultorio real.
export const MAX_MISSED_BOOKINGS_PER_CLINIC_PER_DAY = 500;

/**
 * Registra una reserva perdida si el visitante no se contó ya ese día en la
 * sede y la sede no llegó al máximo del día
 * (docs/spec/booking-closed-link/spec.md). Quien la llama ya sabe que el link
 * está cerrado: la ruta de reservas perdidas y reservar con `BOOKING_CLOSED`.
 */
export class MissedBookingRecorder {
  constructor(
    private readonly missedBookings: IMissedBookings,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async recordUnderDailyLimit(
    accountId: ULID,
    clinicId: ULID,
    visitorId: VisitorId,
  ): Promise<void> {
    const now = this.now();
    const today = await this.missedBookings.countForClinicOn(
      accountId,
      clinicId,
      now,
    );
    // Se cuenta y después se escribe: una ráfaga de pedidos a la vez puede
    // pasar el máximo por los que lleguen juntos. Se acepta: el máximo sólo
    // frena a un script, y lo cierra el límite por IP (WIZ-44).
    if (today >= MAX_MISSED_BOOKINGS_PER_CLINIC_PER_DAY) return;
    await this.missedBookings.record({
      accountId,
      clinicId,
      at: now,
      visitorId,
    });
  }
}
