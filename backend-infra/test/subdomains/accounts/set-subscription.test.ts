import assert from "node:assert/strict";
import { test } from "node:test";
import { AuthorizeRequestUseCase } from "../../../src/authorization/application/authorize-request.usecase";
import { SetSubscriptionUseCase } from "../../../src/subdomains/accounts/application/set-subscription.usecase";
import {
  NOT_ACCOUNT_OWNER,
  PLAN_FAILED,
} from "../../../src/subdomains/accounts/handlers/http-messages";
import { handleSetSubscription } from "../../../src/subdomains/accounts/handlers/set-subscription.http";
import {
  buildUser,
  COGNITO_SUB,
  InMemoryAccountOwners,
  InMemoryClinicOrganizations,
  InMemorySubscriptions,
  InMemoryUsers,
  privateEvent,
  readDeclaredPolicy,
} from "../../fakes";

const declaredPolicy = readDeclaredPolicy("SetSubscriptionFunction");
const NOW = new Date("2026-11-30T15:00:00.000Z");
const ANOTHER_USER_ID = "01M6MSQWFCK15Q3X04AQEQ0SFY";

const planEvent = (body: unknown) =>
  privateEvent({ body: JSON.stringify(body) });

const subscriptionFlow = ({ isOwner = true } = {}) => {
  const user = buildUser();
  const users = new InMemoryUsers([user]);
  users.incompleteOnboarding.add(user.id);
  const owners = new InMemoryAccountOwners();
  owners.owners.set(user.accountId, isOwner ? user.id : ANOTHER_USER_ID);
  const subscriptions = new InMemorySubscriptions();
  return {
    user,
    users,
    subscriptions,
    call: (event = planEvent({ plan: "FREE" })) =>
      handleSetSubscription(event, {
        authorizeRequest: new AuthorizeRequestUseCase(
          users,
          new InMemoryClinicOrganizations(),
          declaredPolicy,
        ),
        setSubscription: new SetSubscriptionUseCase(
          owners,
          subscriptions,
          () => NOW,
        ),
      }),
  };
};

const body = (response: { body: string }) => JSON.parse(response.body);

test("PUT /api/accounts/me/subscription con FREE crea el plan de la cuenta, y repetirlo responde 200 sin cambiar nada", async () => {
  const { call, user, subscriptions } = subscriptionFlow();

  const first = await call();
  const second = await call();

  assert.equal(first.statusCode, 200);
  assert.deepEqual(body(first), { plan: "FREE" });
  assert.equal(second.statusCode, 200);
  assert.deepEqual(body(second), { plan: "FREE" });
  assert.deepEqual(
    [...subscriptions.subscriptions.values()],
    [{ accountId: user.accountId, plan: "FREE", createdAt: NOW }],
  );
});

test("si la cuenta ya tiene un plan asignado a mano, guardar FREE no lo cambia y responde el plan que tiene", async () => {
  const { call, user, subscriptions } = subscriptionFlow();
  subscriptions.subscriptions.set(user.accountId, {
    accountId: user.accountId,
    plan: "CONSULTORIO",
    createdAt: NOW,
  });

  const response = await call();

  assert.equal(response.statusCode, 200);
  assert.deepEqual(body(response), { plan: "CONSULTORIO" });
  assert.equal(
    subscriptions.subscriptions.get(user.accountId)?.plan,
    "CONSULTORIO",
  );
});

test("durante la beta, un plan que no es FREE responde 400 y no guarda nada", async () => {
  for (const plan of ["CONSULTORIO", "CLINICA", "RED"]) {
    const { call, subscriptions } = subscriptionFlow();

    const response = await call(planEvent({ plan }));

    assert.equal(response.statusCode, 400);
    assert.deepEqual(body(response), {
      message: "Durante la beta, todas las cuentas empiezan en Gratis.",
    });
    assert.equal(subscriptions.subscriptions.size, 0);
  }
});

test("un plan que no existe, o ninguno, responde 400 con «Elige un plan.»", async () => {
  for (const invalid of [{ plan: "PREMIUM" }, {}]) {
    const response = await subscriptionFlow().call(planEvent(invalid));

    assert.equal(response.statusCode, 400);
    assert.deepEqual(body(response), { message: "Elige un plan." });
  }
});

test("sólo el dueño de la cuenta puede guardar el plan; otro usuario recibe 403", async () => {
  const { call, subscriptions } = subscriptionFlow({ isOwner: false });

  const response = await call();

  assert.equal(response.statusCode, 403);
  assert.deepEqual(body(response), { message: NOT_ACCOUNT_OWNER });
  assert.equal(subscriptions.subscriptions.size, 0);
});

test("un cuerpo que no es un objeto JSON responde 400 con «La solicitud no es válida.»", async () => {
  for (const event of [
    privateEvent({ body: null }),
    privateEvent({ body: "FREE" }),
    privateEvent({ body: JSON.stringify(["FREE"]) }),
  ]) {
    const response = await subscriptionFlow().call(event);

    assert.equal(response.statusCode, 400);
    assert.deepEqual(body(response), { message: "La solicitud no es válida." });
  }
});

test("el ROUTE_POLICY de SetSubscriptionFunction no exige el onboarding terminado ni membership", () => {
  assert.deepEqual(declaredPolicy, { onboardingCompleted: false });
});

test("si falla DynamoDB al escribir o al leer la sesión, responde 500 con el mensaje de la ruta", async (context) => {
  context.mock.method(console, "error", () => {});
  const failingWrite = subscriptionFlow();
  failingWrite.subscriptions.failOnWrite = true;
  const failingRead = subscriptionFlow();
  failingRead.users.failOnRead = true;

  for (const flow of [failingWrite, failingRead]) {
    const response = await flow.call();

    assert.equal(response.statusCode, 500);
    assert.deepEqual(body(response), { message: PLAN_FAILED });
  }
});

test("ni los datos personales ni los tokens aparecen en los logs", async (context) => {
  const errors = context.mock.method(console, "error", () => {});
  const flow = subscriptionFlow();
  const secrets = ["ana@clinica.pe", COGNITO_SUB, "eyJhbGciOi.token.firma"];
  flow.subscriptions.createIfAbsent = async () => {
    throw new Error(`falló con ${secrets.join(" ")}`);
  };

  const response = await flow.call();

  const logged = JSON.stringify(
    errors.mock.calls.map((call) => call.arguments),
  );
  assert.equal(response.statusCode, 500);
  for (const secret of secrets) {
    assert.equal(logged.includes(secret), false, secret);
  }
});
