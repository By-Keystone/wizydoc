import type { ULID } from "ulid";
import type { VisitorId } from "../domain/visitor-id";
import type { BookingLink } from "./booking-link";
import type { GetBookingClinicUseCase } from "./get-booking-clinic.usecase";
import type { MissedBookingRecorder } from "./missed-booking-recorder";
import type { IBookingDirectory } from "./ports/booking-directory.port";

export type RecordMissedBookingResult =
  | { kind: "done" }
  | { kind: "not-found" };

/**
 * Un paciente vio el link cerrado (docs/spec/booking-closed-link/spec.md).
 * Responde igual registre o no, para no decir nada del estado de la cuenta.
 */
export class RecordMissedBookingUseCase {
  constructor(
    private readonly directory: Pick<IBookingDirectory, "findClinic">,
    private readonly bookingClinic: Pick<GetBookingClinicUseCase, "execute">,
    private readonly bookingLink: Pick<BookingLink, "isClosed">,
    private readonly recorder: Pick<
      MissedBookingRecorder,
      "recordUnderDailyLimit"
    >,
  ) {}

  async execute(
    clinicId: ULID,
    visitorId: VisitorId,
  ): Promise<RecordMissedBookingResult> {
    const clinic = await this.directory.findClinic(clinicId);
    if (!clinic) return { kind: "not-found" };
    // Primero el link: abierto, que es lo común, no hace falta leer médicos.
    if (!(await this.bookingLink.isClosed(clinic.accountId))) {
      return { kind: "done" };
    }
    // Sin médicos, el paciente no habría podido reservar igual.
    const result = await this.bookingClinic.execute(clinicId);
    if (result.kind === "not-found" || result.doctors.length === 0) {
      return { kind: "done" };
    }
    await this.recorder.recordUnderDailyLimit(
      clinic.accountId,
      clinic.id,
      visitorId,
    );
    return { kind: "done" };
  }
}
