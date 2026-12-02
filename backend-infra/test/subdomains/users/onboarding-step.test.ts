import assert from "node:assert/strict";
import { test } from "node:test";
import {
  type OnboardingProgress,
  onboardingStepOf,
} from "../../../src/subdomains/users/domain/onboarding-step";

const progress = (
  overrides: Partial<OnboardingProgress> = {},
): OnboardingProgress => ({
  completed: false,
  hasPersonalData: true,
  accountHasPlan: true,
  isOrganizationAdmin: true,
  ...overrides,
});

test("el paso es PERSONAL_DATA mientras le falten los datos personales", () => {
  assert.equal(
    onboardingStepOf(
      progress({
        hasPersonalData: false,
        accountHasPlan: false,
        isOrganizationAdmin: false,
      }),
    ),
    "PERSONAL_DATA",
  );
  assert.equal(
    onboardingStepOf(progress({ hasPersonalData: false })),
    "PERSONAL_DATA",
  );
});

test("el paso es PLAN cuando tiene los datos y su cuenta no tiene plan, y CLINIC cuando tiene el plan y no es ADMIN de una organización de su cuenta", () => {
  assert.equal(
    onboardingStepOf(
      progress({ accountHasPlan: false, isOrganizationAdmin: false }),
    ),
    "PLAN",
  );
  assert.equal(
    onboardingStepOf(progress({ isOrganizationAdmin: false })),
    "CLINIC",
  );
});

test("el paso es SCHEDULE cuando tiene los tres pasos obligatorios y no terminó", () => {
  assert.equal(onboardingStepOf(progress()), "SCHEDULE");
});

test("el paso es COMPLETED cuando terminó el onboarding, aunque después le falte algún dato", () => {
  assert.equal(onboardingStepOf(progress({ completed: true })), "COMPLETED");
  assert.equal(
    onboardingStepOf({
      completed: true,
      hasPersonalData: false,
      accountHasPlan: false,
      isOrganizationAdmin: false,
    }),
    "COMPLETED",
  );
});
