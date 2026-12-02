import assert from "node:assert/strict";
import { test } from "node:test";
import { AuthorizeRequestUseCase } from "../../../src/authorization/application/authorize-request.usecase";
import type { Membership } from "../../../src/authorization/domain/membership.entity";
import { CompleteOnboardingUseCase } from "../../../src/subdomains/users/application/complete-onboarding.usecase";
import { OnboardingProgressReader } from "../../../src/subdomains/users/application/onboarding-progress";
import type { PersonalData } from "../../../src/subdomains/users/domain/user.entity";
import { handleCompleteOnboarding } from "../../../src/subdomains/users/handlers/complete-onboarding.http";
import {
  COMPLETE_ONBOARDING_FAILED,
  ONBOARDING_STEP_MISSING,
} from "../../../src/subdomains/users/handlers/http-messages";
import {
  buildUser,
  COGNITO_SUB,
  InMemoryAccountOverviews,
  InMemoryClinicOrganizations,
  InMemoryUserProfiles,
  InMemoryUsers,
  privateEvent,
  readDeclaredPolicy,
} from "../../fakes";

const declaredPolicy = readDeclaredPolicy("CompleteOnboardingFunction");
const FIRST = new Date("2026-11-30T15:00:00.000Z");
const LATER = new Date("2026-12-01T09:00:00.000Z");
const ORGANIZATION_ID = "01M6MSQWFCK15Q3X04AQEQ0SB0";

const anaData = {
  givenName: "Ana",
  familyName: "Pérez",
  phone: "+51987654321",
  treatment: null,
} as unknown as PersonalData;

const completeFlow = ({
  hasPersonalData = true,
  hasPlan = true,
  isAdmin = true,
} = {}) => {
  const user = buildUser();
  if (hasPersonalData) Object.assign(user, anaData);
  const users = new InMemoryUsers([user]);
  users.incompleteOnboarding.add(user.id);
  const admin: Membership = {
    resourceId: ORGANIZATION_ID,
    resourceType: "ORGANIZATION",
    accountId: user.accountId,
    role: "ADMIN",
  };
  users.memberships.set(user.id, isAdmin ? [admin] : []);
  const accounts = new InMemoryAccountOverviews();
  accounts.accounts.set(user.accountId, { ownerUserId: user.id, hasPlan });
  const profiles = new InMemoryUserProfiles(users);
  let now = FIRST;
  return {
    user,
    users,
    profiles,
    later: () => {
      now = LATER;
    },
    call: () =>
      handleCompleteOnboarding(privateEvent(), {
        authorizeRequest: new AuthorizeRequestUseCase(
          users,
          new InMemoryClinicOrganizations(),
          declaredPolicy,
        ),
        completeOnboarding: new CompleteOnboardingUseCase(
          new OnboardingProgressReader(accounts, profiles),
          profiles,
          () => now,
        ),
      }),
  };
};

const body = (response: { body: string }) => JSON.parse(response.body);

test("terminar el onboarding guarda OnboardingCompletedAt cuando están los tres pasos obligatorios, con o sin horario", async () => {
  const { call, user, profiles, users } = completeFlow();

  const response = await call();

  assert.equal(response.statusCode, 200);
  assert.deepEqual(body(response), { onboardingStep: "COMPLETED" });
  assert.deepEqual(profiles.completedAt.get(user.id), FIRST);
  assert.equal(users.incompleteOnboarding.has(user.id), false);
});

test("terminar con un paso obligatorio pendiente responde 409 con ese paso y no guarda nada", async () => {
  const cases = [
    [{ hasPersonalData: false }, "PERSONAL_DATA"],
    [{ hasPlan: false }, "PLAN"],
    [{ isAdmin: false }, "CLINIC"],
  ] as const;
  for (const [overrides, missing] of cases) {
    const { call, profiles } = completeFlow(overrides);

    const response = await call();

    assert.equal(response.statusCode, 409);
    assert.deepEqual(body(response), {
      message: ONBOARDING_STEP_MISSING,
      onboardingStep: missing,
    });
    assert.equal(profiles.completedAt.size, 0);
  }
});

test("terminar dos veces responde 200 sin cambiar la fecha", async () => {
  const flow = completeFlow();
  await flow.call();
  flow.later();

  const second = await flow.call();

  assert.equal(second.statusCode, 200);
  assert.deepEqual(body(second), { onboardingStep: "COMPLETED" });
  assert.deepEqual(flow.profiles.completedAt.get(flow.user.id), FIRST);
});

test("el ROUTE_POLICY de CompleteOnboardingFunction no exige el onboarding terminado ni membership", () => {
  assert.deepEqual(declaredPolicy, { onboardingCompleted: false });
});

test("si falla DynamoDB al guardar o al leer la sesión, responde 500 con el mensaje de la ruta", async (context) => {
  context.mock.method(console, "error", () => {});
  const failingWrite = completeFlow();
  failingWrite.profiles.completeOnboarding = async () => {
    throw new Error("ConditionalCheckFailedException");
  };
  const failingRead = completeFlow();
  failingRead.users.failOnRead = true;

  for (const flow of [failingWrite, failingRead]) {
    const response = await flow.call();

    assert.equal(response.statusCode, 500);
    assert.deepEqual(body(response), { message: COMPLETE_ONBOARDING_FAILED });
  }
});

test("ni los datos personales ni los tokens aparecen en los logs", async (context) => {
  const errors = context.mock.method(console, "error", () => {});
  const flow = completeFlow();
  const secrets = [
    "Ana",
    "987654321",
    "ana@clinica.pe",
    COGNITO_SUB,
    "eyJhbGciOi.token.firma",
  ];
  flow.profiles.completeOnboarding = async () => {
    throw new Error(`falló con ${secrets.join(" ")}`);
  };

  const response = await flow.call();

  const logged = JSON.stringify(
    errors.mock.calls.map((call) => call.arguments),
  );
  assert.equal(response.statusCode, 500);
  for (const secret of secrets) {
    assert.equal(logged.includes(secret), false, secret);
    assert.equal(response.body.includes(secret), false, secret);
  }
});
