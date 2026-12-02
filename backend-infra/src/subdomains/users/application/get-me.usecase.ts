import type { ULID } from "ulid";
import type { Membership } from "../../../authorization/domain/membership.entity";
import type { SessionUser } from "../../../authorization/domain/session-user.entity";
import type { OnboardingStep } from "../domain/onboarding-step";
import type { OnboardingProgressReader } from "./onboarding-progress";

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
  constructor(private readonly progress: OnboardingProgressReader) {}

  async execute(input: GetMeInput): Promise<Me> {
    const { user } = input;
    const { account, personalData, step } = await this.progress.read(input);
    return {
      id: user.id,
      email: user.email,
      givenName: personalData.givenName ?? null,
      familyName: personalData.familyName ?? null,
      phone: personalData.phone ?? null,
      treatment: personalData.treatment ?? null,
      accountId: user.accountId,
      isAccountOwner: account.ownerUserId === user.id,
      onboardingStep: step,
    };
  }
}
