import type { ULID } from "ulid";
import { doctorDisplayName } from "../domain/doctor-name";
import type {
  BookingClinic,
  IBookingDirectory,
} from "./ports/booking-directory.port";

export interface BookingDoctor {
  id: ULID;
  displayName: string;
  specialties: string[];
}

export type GetBookingClinicResult =
  | { kind: "found"; clinic: BookingClinic; doctors: BookingDoctor[] }
  | { kind: "not-found" };

const byName = (a: string, b: string) => a.localeCompare(b, "es");

/**
 * La sede y los médicos que reciben reservas en ella
 * (docs/spec/booking-portal-read/spec.md): membership directa `DOCTOR`, al
 * menos una especialidad y horario en la sede. Sin nombre guardado no hay
 * nombre público que mostrar, así que tampoco recibe reservas (plan.md).
 */
export class GetBookingClinicUseCase {
  constructor(private readonly directory: IBookingDirectory) {}

  async execute(clinicId: ULID): Promise<GetBookingClinicResult> {
    const [clinic, memberships, scheduledIds] = await Promise.all([
      this.directory.findClinic(clinicId),
      this.directory.findDoctorMemberships(clinicId),
      this.directory.findScheduledUserIds(clinicId),
    ]);
    if (!clinic) return { kind: "not-found" };

    const scheduled = new Set(scheduledIds);
    const bookable = memberships.filter(
      ({ userId, specialties }) =>
        specialties.length > 0 && scheduled.has(userId),
    );
    const doctors = await Promise.all(
      bookable.map(async ({ userId, specialties }) => {
        const name = await this.directory.findDoctorName(userId);
        return name
          ? {
              id: userId,
              displayName: doctorDisplayName(name),
              specialties: [...specialties].sort(byName),
            }
          : undefined;
      }),
    );

    return {
      kind: "found",
      clinic,
      doctors: doctors
        .filter((doctor): doctor is BookingDoctor => doctor !== undefined)
        .sort((a, b) => byName(a.displayName, b.displayName)),
    };
  }
}
