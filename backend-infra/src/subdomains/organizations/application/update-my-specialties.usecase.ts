import type { ULID } from "ulid";
import { z } from "zod";
import type { AuthorizedRequest } from "../../../authorization/application/authorize-request.usecase";
import { specialtySchema } from "../../../specialties";
import type { IDoctorSpecialties } from "../domain/repository/doctor-specialties.repository";
import type { IOrganizationDirectory } from "../domain/repository/organization-directory.repository";
import {
  attendsInClinic,
  isAdminOfClinicOrganization,
} from "./doctor-in-clinic";

export const INVALID_SPECIALTIES = "Elige de 1 a 5 especialidades de la lista.";
const MAX_SPECIALTIES = 5;

// De 1 a 5, de la lista y sin repetir. No se vacía, como el horario.
export const updateMySpecialtiesInputSchema = z.object(
  {
    specialties: z
      .array(specialtySchema(INVALID_SPECIALTIES), {
        error: INVALID_SPECIALTIES,
      })
      .min(1, { error: INVALID_SPECIALTIES })
      .max(MAX_SPECIALTIES, { error: INVALID_SPECIALTIES })
      .refine((names) => new Set(names).size === names.length, {
        error: INVALID_SPECIALTIES,
      }),
  },
  { error: INVALID_SPECIALTIES },
);

export type UpdateMySpecialtiesInput = z.output<
  typeof updateMySpecialtiesInputSchema
>;

export type UpdateMySpecialtiesResult =
  | { kind: "saved"; specialties: string[] }
  | { kind: "forbidden" };

/** Reemplaza las especialidades del usuario en la sede. */
export class UpdateMySpecialtiesUseCase {
  constructor(
    private readonly specialties: Pick<IDoctorSpecialties, "replace">,
    private readonly directory: Pick<IOrganizationDirectory, "findClinics">,
  ) {}

  async execute(
    request: Pick<
      AuthorizedRequest,
      "user" | "directMembership" | "memberships"
    >,
    clinicId: ULID,
    { specialties }: UpdateMySpecialtiesInput,
  ): Promise<UpdateMySpecialtiesResult> {
    if (
      !attendsInClinic(request, clinicId) ||
      !(await isAdminOfClinicOrganization(request, clinicId, this.directory))
    ) {
      return { kind: "forbidden" };
    }
    const saved = await this.specialties.replace(
      request.user.id,
      clinicId,
      specialties,
    );
    return saved ? { kind: "saved", specialties } : { kind: "forbidden" };
  }
}
