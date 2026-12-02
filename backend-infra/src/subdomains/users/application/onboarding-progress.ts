import type { Membership } from "../../../authorization/domain/membership.entity";
import type { SessionUser } from "../../../authorization/domain/session-user.entity";
import type { IUserProfiles } from "../domain/repository/user-profile.repository";
import {
  type OnboardingStep,
  onboardingStepOf,
} from "../domain/onboarding-step";
import type { PersonalData } from "../domain/user.entity";
import type {
  AccountOverview,
  IAccountOverviews,
} from "./ports/account-overview.port";

export interface OnboardingProgressInput {
  user: SessionUser;
  memberships: Membership[];
}

export interface OnboardingProgressView {
  account: AccountOverview;
  personalData: Partial<PersonalData>;
  // El paso según los datos, sin contar si ya terminó: terminar el onboarding
  // lo usa para saber qué paso obligatorio falta.
  stepFromData: OnboardingStep;
  step: OnboardingStep;
}

// Lo que GET /api/me y terminar el onboarding leen para calcular el paso, en
// un solo lugar: así los dos nunca difieren.
export class OnboardingProgressReader {
  constructor(
    private readonly accounts: IAccountOverviews,
    private readonly profiles: Pick<IUserProfiles, "findPersonalData">,
  ) {}

  async read({
    user,
    memberships,
  }: OnboardingProgressInput): Promise<OnboardingProgressView> {
    const [account, personalData] = await Promise.all([
      this.accounts.findByAccountId(user.accountId),
      this.profiles.findPersonalData(user.id),
    ]);
    // El registro crea el usuario y su cuenta en la misma transacción: un
    // usuario sin cuenta es un dato roto, no un caso del negocio.
    if (!account) throw new Error("El usuario de la sesión no tiene cuenta.");

    const progress = {
      // El tratamiento es opcional: no cuenta para «Tus datos».
      hasPersonalData: Boolean(
        personalData.givenName && personalData.familyName && personalData.phone,
      ),
      accountHasPlan: account.hasPlan,
      isOrganizationAdmin: memberships.some(
        (membership) =>
          membership.resourceType === "ORGANIZATION" &&
          membership.role === "ADMIN" &&
          membership.accountId === user.accountId,
      ),
    };
    return {
      account,
      personalData,
      stepFromData: onboardingStepOf({ ...progress, completed: false }),
      step: onboardingStepOf({
        ...progress,
        completed: user.onboardingCompleted,
      }),
    };
  }
}
