import type { IUserProfiles } from "../domain/repository/user-profile.repository";
import type { OnboardingStep } from "../domain/onboarding-step";
import type {
  OnboardingProgressInput,
  OnboardingProgressReader,
} from "./onboarding-progress";

export type CompleteOnboardingResult =
  | { kind: "completed" }
  | { kind: "missing-step"; onboardingStep: OnboardingStep };

// Terminar exige sólo los pasos obligatorios: los datos personales, el plan
// de la cuenta y la organización. El horario (y, cuando existan, las
// invitaciones) son opcionales: «Lo hago después» es terminar sin ellos
// (docs/spec/onboarding-by-subdomain/spec.md).
export class CompleteOnboardingUseCase {
  constructor(
    private readonly progress: Pick<OnboardingProgressReader, "read">,
    private readonly profiles: Pick<IUserProfiles, "completeOnboarding">,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async execute(
    input: OnboardingProgressInput,
  ): Promise<CompleteOnboardingResult> {
    // Ya terminó: repetirlo no cambia nada.
    if (input.user.onboardingCompleted) return { kind: "completed" };

    const { stepFromData } = await this.progress.read(input);
    if (stepFromData !== "SCHEDULE") {
      return { kind: "missing-step", onboardingStep: stepFromData };
    }

    await this.profiles.completeOnboarding(input.user.id, this.now());
    return { kind: "completed" };
  }
}
