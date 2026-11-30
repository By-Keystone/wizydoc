import type { ULID } from "ulid";
import type { Membership } from "../../../authorization/domain/membership.entity";
import type { SessionUser } from "../../../authorization/domain/session-user.entity";
import {
  type OnboardingStep,
  onboardingStepOf,
} from "../domain/onboarding-step";
import type { IUserProfiles } from "../domain/repository/user-profile.repository";
import type { IAccountOverviews } from "./ports/account-overview.port";

export interface Me {
  id: ULID;
  email: string;
  givenName: string | null;
  familyName: string | null;
  phone: string | null;
  treatment: string | null;
  accountId: ULID;
  isAccountOwner: boolean;
  onboardingStep: OnboardingStep;
}

export interface GetMeInput {
  user: SessionUser;
  memberships: Membership[];
}

export class GetMeUseCase {
  constructor(
    private readonly accounts: IAccountOverviews,
    private readonly profiles: Pick<IUserProfiles, "findPersonalData">,
  ) {}

  async execute({ user, memberships }: GetMeInput): Promise<Me> {
    const [account, personalData] = await Promise.all([
      this.accounts.findByAccountId(user.accountId),
      this.profiles.findPersonalData(user.id),
    ]);
    // El registro crea el usuario y su cuenta en la misma transacción: un
    // usuario sin cuenta es un dato roto, no un caso del negocio.
    if (!account) throw new Error("El usuario de la sesión no tiene cuenta.");

    const isOrganizationAdmin = memberships.some(
      (membership) =>
        membership.resourceType === "ORGANIZATION" &&
        membership.role === "ADMIN" &&
        membership.accountId === user.accountId,
    );

    return {
      id: user.id,
      email: user.email,
      givenName: personalData.givenName ?? null,
      familyName: personalData.familyName ?? null,
      phone: personalData.phone ?? null,
      treatment: personalData.treatment ?? null,
      accountId: user.accountId,
      isAccountOwner: account.ownerUserId === user.id,
      onboardingStep: onboardingStepOf({
        completed: user.onboardingCompleted,
        // El tratamiento es opcional: no cuenta para «Tus datos».
        hasPersonalData: Boolean(
          personalData.givenName &&
            personalData.familyName &&
            personalData.phone,
        ),
        accountHasPlan: account.hasPlan,
        isOrganizationAdmin,
      }),
    };
  }
}
