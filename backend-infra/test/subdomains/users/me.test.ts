import assert from "node:assert/strict";
import { test } from "node:test";
import { App } from "aws-cdk-lib";
import { Template } from "aws-cdk-lib/assertions";
import { BackendStack } from "../../../infra/backend-stack";
import {
  AuthorizeRequestUseCase,
  type RoutePolicy,
} from "../../../src/authorization/application/authorize-request.usecase";
import type { Membership } from "../../../src/authorization/domain/membership.entity";
import type { PersonalData } from "../../../src/subdomains/users/domain/user.entity";
import { GetMeUseCase } from "../../../src/subdomains/users/application/get-me.usecase";
import { OnboardingProgressReader } from "../../../src/subdomains/users/application/onboarding-progress";
import { handleMe } from "../../../src/subdomains/users/handlers/me.http";
import {
  buildUser,
  COGNITO_SUB,
  InMemoryAccountOverviews,
  InMemoryClinicOrganizations,
  InMemoryUserProfiles,
  InMemoryUsers,
  privateEvent,
} from "../../fakes";

const OWNER_USER_ID = "01M6MSQWFCK15Q3X04AQEQ0SFY";
const ORGANIZATION_ID = "01M6MSQWFCK15Q3X04AQEQ0SB0";

const anaData = {
  givenName: "Ana",
  familyName: "Pérez",
  phone: "+51987654321",
  treatment: null,
} as unknown as PersonalData;

const adminOf = (accountId: string): Membership => ({
  resourceId: ORGANIZATION_ID,
  resourceType: "ORGANIZATION",
  accountId,
  role: "ADMIN",
});

const readDeclaredPolicy = (): RoutePolicy => {
  const stack = new BackendStack(
    new App({ context: { "aws:cdk:bundling-stacks": [] } }),
    "MePolicyTest",
    {
      env: { account: "111111111111", region: "us-east-2" },
      hostedZoneId: "Z0000000000000000000",
      zoneName: "wizydoc.app",
      apiDomainName: "api.wizydoc.app",
      frontendUrl: "https://app.wizydoc.app",
      emailFrom: "WizyDoc <no-reply@wizydoc.app>",
      termsAcceptanceRequired: false,
    },
  );
  const [meFunction] = Object.entries(
    Template.fromStack(stack).findResources("AWS::Lambda::Function"),
  )
    .filter(([logicalId]) => logicalId.startsWith("MeFunction"))
    .map(([, resource]) => resource);
  return JSON.parse(meFunction.Properties.Environment.Variables.ROUTE_POLICY);
};

const declaredPolicy = readDeclaredPolicy();

const meFlow = ({
  user = buildUser(),
  ownerUserId = user.id,
  hasAccount = true,
  hasPlan = false,
  memberships = [],
  onboardingCompleted = false,
  personalData,
}: {
  user?: ReturnType<typeof buildUser>;
  ownerUserId?: string;
  hasAccount?: boolean;
  hasPlan?: boolean;
  memberships?: Membership[];
  onboardingCompleted?: boolean;
  personalData?: PersonalData;
} = {}) => {
  if (personalData) Object.assign(user, personalData);
  const users = new InMemoryUsers([user]);
  users.memberships.set(user.id, memberships);
  if (!onboardingCompleted) users.incompleteOnboarding.add(user.id);
  const accounts = new InMemoryAccountOverviews();
  if (hasAccount)
    accounts.accounts.set(user.accountId, { ownerUserId, hasPlan });
  return {
    users,
    call: (event = privateEvent()) =>
      handleMe(event, {
        authorizeRequest: new AuthorizeRequestUseCase(
          users,
          new InMemoryClinicOrganizations(),
          declaredPolicy,
        ),
        getMe: new GetMeUseCase(
          new OnboardingProgressReader(
            accounts,
            new InMemoryUserProfiles(users),
          ),
        ),
      }),
  };
};

test("GET /api/me con un ID token válido responde 200 con los datos del usuario, su cuenta, si es el dueño y su paso del onboarding, aunque no lo haya terminado", async () => {
  const user = buildUser();

  const response = await meFlow({ user }).call();

  assert.equal(response.statusCode, 200);
  assert.equal(response.headers?.["cache-control"], "no-store");
  assert.deepEqual(JSON.parse(response.body), {
    id: user.id,
    email: "ana@clinica.pe",
    givenName: null,
    familyName: null,
    phone: null,
    treatment: null,
    accountId: user.accountId,
    isAccountOwner: true,
    onboardingStep: "PERSONAL_DATA",
  });
});

test("GET /api/me responde PERSONAL_DATA mientras al usuario le falte el nombre, el apellido o el celular", async () => {
  for (const missing of ["givenName", "familyName", "phone"] as const) {
    const user = buildUser();
    const response = await meFlow({
      user,
      personalData: { ...anaData, [missing]: undefined },
      hasPlan: true,
      memberships: [adminOf(user.accountId)],
    }).call();

    assert.equal(JSON.parse(response.body).onboardingStep, "PERSONAL_DATA");
  }
});

test("GET /api/me responde PLAN cuando tiene los datos y su cuenta no tiene plan, y CLINIC cuando tiene el plan y no es ADMIN de una organización de su cuenta", async () => {
  const plan = await meFlow({ personalData: anaData }).call();
  const clinic = await meFlow({ personalData: anaData, hasPlan: true }).call();
  const user = buildUser();
  const adminOfAnotherAccount = await meFlow({
    user,
    personalData: anaData,
    hasPlan: true,
    memberships: [adminOf("01M6MSQWFCK15Q3X04AQEQ0SC1")],
  }).call();

  assert.equal(JSON.parse(plan.body).onboardingStep, "PLAN");
  assert.equal(JSON.parse(clinic.body).onboardingStep, "CLINIC");
  assert.equal(JSON.parse(adminOfAnotherAccount.body).onboardingStep, "CLINIC");
});

test("GET /api/me responde SCHEDULE cuando tiene los tres pasos obligatorios y no terminó", async () => {
  const user = buildUser();

  const response = await meFlow({
    user,
    personalData: anaData,
    hasPlan: true,
    memberships: [adminOf(user.accountId)],
  }).call();

  assert.equal(JSON.parse(response.body).onboardingStep, "SCHEDULE");
});

test("GET /api/me responde los datos personales que guardó", async () => {
  const response = await meFlow({
    personalData: { ...anaData, treatment: "DRA" } as PersonalData,
  }).call();

  assert.deepEqual(
    (({ givenName, familyName, phone, treatment }) => ({
      givenName,
      familyName,
      phone,
      treatment,
    }))(JSON.parse(response.body)),
    {
      givenName: "Ana",
      familyName: "Pérez",
      phone: "+51987654321",
      treatment: "DRA",
    },
  );
});

test("GET /api/me responde COMPLETED cuando tiene OnboardingCompletedAt, aunque después le falte algún dato", async () => {
  const response = await meFlow({ onboardingCompleted: true }).call();

  assert.equal(JSON.parse(response.body).onboardingStep, "COMPLETED");
});

test("el ROUTE_POLICY de MeFunction no exige el correo confirmado ni el onboarding terminado", () => {
  assert.deepEqual(declaredPolicy, {
    confirmed: false,
    onboardingCompleted: false,
  });
});

test("un usuario que no es dueño de su cuenta recibe isAccountOwner false", async () => {
  const response = await meFlow({ ownerUserId: OWNER_USER_ID }).call();

  assert.equal(JSON.parse(response.body).isAccountOwner, false);
});

test("un ID token válido cuyo sub no tiene usuario responde 401", async () => {
  const response = await meFlow().call(
    privateEvent({ sub: "4b1c7a2e-0000-4000-8000-0000000000ff" }),
  );

  assert.equal(response.statusCode, 401);
  assert.deepEqual(JSON.parse(response.body), {
    message: "Tu sesión venció. Inicia sesión de nuevo.",
  });
});

test("sin cuenta, /api/me responde 500", async (context) => {
  context.mock.method(console, "error", () => {});

  const response = await meFlow({ hasAccount: false }).call();

  assert.equal(response.statusCode, 500);
});

test("ni los tokens ni los datos personales aparecen en los logs", async (context) => {
  const errors = context.mock.method(console, "error", () => {});
  const flow = meFlow();
  const secrets = ["ana@clinica.pe", COGNITO_SUB, "eyJhbGciOi.token.firma"];
  flow.users.findByCognitoSubWithMemberships = async () => {
    throw new Error(`falló con ${secrets.join(" ")}`);
  };

  const response = await flow.call();

  const logged = JSON.stringify(
    errors.mock.calls.map((call) => call.arguments),
  );
  assert.equal(response.statusCode, 500);
  for (const secret of secrets) {
    assert.equal(logged.includes(secret), false);
    assert.equal(response.body.includes(secret), false);
  }
});
