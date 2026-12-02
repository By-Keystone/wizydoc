import type { ULID } from "ulid";
import type { PersonalData } from "../user.entity";

export interface IUserProfiles {
  savePersonalData(userId: ULID, personalData: PersonalData): Promise<void>;
  // Lo que haya guardado: un usuario recién registrado no tiene nada.
  findPersonalData(userId: ULID): Promise<Partial<PersonalData>>;
  // Guarda cuándo terminó el onboarding. Si ya lo había terminado, conserva
  // la primera fecha.
  completeOnboarding(userId: ULID, completedAt: Date): Promise<void>;
}
