import type { ULID } from "ulid";
import type { BookingLink } from "./booking-link";
import type { IBookingDirectory } from "./ports/booking-directory.port";

export type GetBookingStatusResult =
  | {
      kind: "found";
      isAcceptingBookings: boolean;
      patientContact: string | null;
    }
  | { kind: "not-found" };

/** El estado del link (docs/spec/booking-closed-link/spec.md). */
export class GetBookingStatusUseCase {
  constructor(
    private readonly directory: Pick<IBookingDirectory, "findClinic">,
    private readonly bookingLink: Pick<BookingLink, "isClosed">,
  ) {}

  async execute(clinicId: ULID): Promise<GetBookingStatusResult> {
    const clinic = await this.directory.findClinic(clinicId);
    if (!clinic) return { kind: "not-found" };

    const closed = await this.bookingLink.isClosed(clinic.accountId);
    // Con el link abierto el paciente reserva: el contacto no hace falta.
    return {
      kind: "found",
      isAcceptingBookings: !closed,
      patientContact: closed ? clinic.patientContact : null,
    };
  }
}
