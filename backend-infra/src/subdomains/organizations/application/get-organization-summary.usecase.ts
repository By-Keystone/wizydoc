import type { ULID } from "ulid";
import type { IOrganizationDirectory } from "../domain/repository/organization-directory.repository";
import type { IClinicSchedules } from "./ports/clinic-schedules.port";

export interface OrganizationSummary {
  clinicCount: number;
  doctorCount: number;
}

/**
 * Cuántas sedes y cuántos médicos tiene la organización
 * (docs/spec/organization-summary/spec.md). Quién puede verlo lo decide la
 * policy de la ruta: aquí no se vuelve a comprobar.
 */
export class GetOrganizationSummaryUseCase {
  constructor(
    private readonly directory: Pick<
      IOrganizationDirectory,
      "findClinicIds" | "findDirectDoctorIds"
    >,
    private readonly schedules: IClinicSchedules,
  ) {}

  async execute(organizationId: ULID): Promise<OrganizationSummary> {
    const clinicIds = await this.directory.findClinicIds(organizationId);
    const doctorsByClinic = await Promise.all(
      clinicIds.map((clinicId) => this.doctorsWithSchedule(clinicId)),
    );
    // Un `Set`: quien atiende en dos sedes cuenta una vez.
    const doctors = new Set(doctorsByClinic.flat());
    return { clinicCount: clinicIds.length, doctorCount: doctors.size };
  }

  // Médico de la sede: membership directa `DOCTOR` y horario en esa misma
  // sede. El rol heredado de la organización no es atender.
  private async doctorsWithSchedule(clinicId: ULID): Promise<ULID[]> {
    const [doctorIds, scheduledIds] = await Promise.all([
      this.directory.findDirectDoctorIds(clinicId),
      this.schedules.findScheduledUserIds(clinicId),
    ]);
    const scheduled = new Set(scheduledIds);
    return doctorIds.filter((userId) => scheduled.has(userId));
  }
}
