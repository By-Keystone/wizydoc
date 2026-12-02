import assert from "node:assert/strict";
import { test } from "node:test";
import type {
  QueryCommandInput,
  UpdateCommandInput,
} from "@aws-sdk/lib-dynamodb";
import { SessionRepository } from "../../src/authorization/infrastructure/persistence/dynamodb/session.repository";
import { UserProfileRepository } from "../../src/subdomains/users/infrastructure/persistence/dynamodb/user-profile.repository";
import { fromDomainToDynamo } from "../../src/subdomains/users/infrastructure/persistence/dynamodb/user.mappers";
import { buildUser, COGNITO_SUB, sequenceClient } from "../fakes";

// `authorization` no importa `users`: lee el mismo ítem con su propio esquema.
// Estas pruebas son las únicas que ven los dos lados y fallan si se separan.

test("authorization lee el usuario de la sesión con las claves y los atributos con que users lo escribe", async () => {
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
      // Recién registrado: todavía no terminó el onboarding.
      onboardingCompleted: false,
      cognitoSub: user.cognitoSub,
    },
    memberships: [],
  });
});

test("authorization ve terminado el onboarding cuando users guarda OnboardingCompletedAt, en el mismo ítem", async () => {
  const user = buildUser();
  const userItem = fromDomainToDynamo(user);
  const written = sequenceClient({});
  await new UserProfileRepository(
    written.client,
    "MainTable",
  ).completeOnboarding(user.id, new Date("2026-11-30T15:00:00.000Z"));
  const [update] = written.inputs as UpdateCommandInput[];
  const attribute = Object.values(update.ExpressionAttributeNames ?? {})[0];
  assert.deepEqual(update.Key, { PK: userItem.PK, SK: userItem.SK });

  const { client } = sequenceClient(
    { Items: [{ ItemType: userItem.ItemType, Id: userItem.Id }] },
    {
      Items: [{ ...userItem, [String(attribute)]: "2026-11-30T15:00:00.000Z" }],
    },
  );
  const session = await new SessionRepository(
    client,
    "MainTable",
  ).findByCognitoSubWithMemberships(COGNITO_SUB);

  assert.equal(session?.user.onboardingCompleted, true);
});
