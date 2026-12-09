import type { ULID } from "ulid";
import type { IMissedBookings } from "./ports/missed-bookings.port";

// Sin un máximo, un bucle contra la ruta pública inflaría el número.
export const MAX_MISSED_BOOKINGS_PER_CLINIC_PER_DAY = 50;

/**
 * Registra una reserva perdida si la sede no llegó al máximo del día
 * (docs/spec/booking-closed-link/spec.md). Quien la llama ya sabe que el link
 * está cerrado: la ruta de reservas perdidas y reservar con `BOOKING_CLOSED`.
 */
export class MissedBookingRecorder {
  constructor(
    private readonly missedBookings: IMissedBookings,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async recordUnderDailyLimit(accountId: ULID, clinicId: ULID): Promise<void> {
    const now = this.now();
    const today = await this.missedBookings.countForClinicOn(
      accountId,
      clinicId,
      now,
    );
    if (today >= MAX_MISSED_BOOKINGS_PER_CLINIC_PER_DAY) return;
    // La siguiente toma el número `today`. Si otra visita lo tomó a la vez,
    // la suya ya cuenta: no se reintenta.
    await this.missedBookings.record(accountId, clinicId, now, today);
  }
}
