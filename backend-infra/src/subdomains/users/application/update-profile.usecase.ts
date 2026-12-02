import type { ULID } from "ulid";
import { z } from "zod";
import { INVALID_REQUEST } from "../../../http/messages";
import type { IUserProfiles } from "../domain/repository/user-profile.repository";
import type { PersonalData } from "../domain/user.entity";
import {
  familyNameSchema,
  givenNameSchema,
} from "../domain/value-objects/person-name.vo";
import { phoneSchema } from "../domain/value-objects/phone.vo";
import { treatmentSchema } from "../domain/value-objects/treatment.vo";

export const updateProfileInputSchema = z.object(
  {
    givenName: givenNameSchema,
    familyName: familyNameSchema,
    phone: phoneSchema,
    treatment: treatmentSchema.nullable().default(null),
  },
  { error: INVALID_REQUEST },
);

// «Tus datos» durante el onboarding y «Mi perfil» después: la misma ruta, sin
// pasos que avanzar (docs/spec/onboarding-by-subdomain/spec.md).
export class UpdateProfileUseCase {
  constructor(
    private readonly profiles: Pick<IUserProfiles, "savePersonalData">,
  ) {}

  async execute(
    userId: ULID,
    personalData: PersonalData,
  ): Promise<PersonalData> {
    await this.profiles.savePersonalData(userId, personalData);
    return personalData;
  }
}
