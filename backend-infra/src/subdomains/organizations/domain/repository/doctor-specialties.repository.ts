import type { ULID } from "ulid";

/** Las especialidades de un médico en una sede, en su membership `DOCTOR`. */
export interface IDoctorSpecialties {
  /** `undefined` si el usuario no tiene membership `DOCTOR` en la sede. */
  find(userId: ULID, clinicId: ULID): Promise<string[] | undefined>;
  /** `false` si el usuario no tiene membership `DOCTOR` en la sede. */
  replace(
    userId: ULID,
    clinicId: ULID,
    specialties: string[],
  ): Promise<boolean>;
}
