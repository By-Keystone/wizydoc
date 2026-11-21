import assert from "node:assert/strict";
import { test } from "node:test";
import type { QueryCommandInput } from "@aws-sdk/lib-dynamodb";
import { ONBOARDING_STEPS as SESSION_ONBOARDING_STEPS } from "../../lib/src/access/domain/session-user.entity";
import { SessionRepository } from "../../lib/src/access/infrastructure/persistence/dynamodb/session.repository";
import { ONBOARDING_STEPS } from "../../lib/src/users/domain/user.entity";
import { fromDomainToDynamo } from "../../lib/src/users/infrastructure/persistence/dynamodb/user.mappers";
import { buildUser, COGNITO_SUB, sequenceClient } from "../fakes";

// `access` no importa `users`: lee el mismo ítem con su propio esquema. Estas
// pruebas son las únicas que ven los dos lados y fallan si se separan.

test("access conoce los mismos pasos del onboarding que users", () => {
  assert.deepEqual(SESSION_ONBOARDING_STEPS, ONBOARDING_STEPS);
});

test("access lee el usuario de la sesión con las claves y los atributos con que users lo escribe", async () => {
  const user = buildUser();
  const userItem = fromDomainToDynamo(user);
  const { client, inputs } = sequenceClient(
    { Items: [{ ItemType: userItem.ItemType, Id: userItem.Id }] },
    { Items: [userItem] },
  );

  const session = await new SessionRepository(
    client,
    "MainTable",
  ).findByCognitoSubWithMemberships(COGNITO_SUB);

  const [index, partition] = inputs as QueryCommandInput[];
  assert.equal(index?.ExpressionAttributeValues?.[":gsi2pk"], userItem.GSI2PK);
  assert.equal(partition?.ExpressionAttributeValues?.[":pk"], userItem.PK);
  assert.equal(
    partition?.ExpressionAttributeValues?.[":user"],
    userItem.ItemType,
  );
  assert.deepEqual(session, {
    user: {
      id: user.id,
      email: user.email,
      confirmed: user.confirmed,
      accountId: user.accountId,
      onboardingStep: user.onboardingStep,
      cognitoSub: user.cognitoSub,
    },
    memberships: [],
  });
});
