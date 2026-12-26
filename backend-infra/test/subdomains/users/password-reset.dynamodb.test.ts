import assert from "node:assert/strict";
import { test } from "node:test";
import { ConditionalCheckFailedException } from "@aws-sdk/client-dynamodb";
import type {
  DeleteCommandInput,
  GetCommandInput,
  PutCommandInput,
  QueryCommandInput,
} from "@aws-sdk/lib-dynamodb";
import {
  createPasswordReset,
  readPasswordResetToken,
} from "../../../src/subdomains/users/domain/password-reset.entity";
import { emailSchema } from "../../../src/subdomains/users/domain/value-objects/email.vo";
import {
  PASSWORD_RESET_RATE_LIMIT,
  PASSWORD_RESET_SEND_RATE_LIMIT,
} from "../../../src/subdomains/users/infrastructure/persistence/dynamodb/ip-rate-limit";
import { PasswordResetRepository } from "../../../src/subdomains/users/infrastructure/persistence/dynamodb/password-reset.repository";
import { UserRepository } from "../../../src/subdomains/users/infrastructure/persistence/dynamodb/user.repository";
import { capturingClient } from "../../fakes";

const USER = "01M6MSQWFCK15Q3X04AQEQ0S8Q";
const NOW = new Date("2026-12-24T10:00:00.000Z");

test("el token lleva el usuario y 32 bytes al azar; sólo se guarda el hash del secreto", () => {
  const reset = createPasswordReset(USER, NOW);
  const read = readPasswordResetToken(reset.token);

  assert.match(reset.token, new RegExp(`^${USER}\\.[A-Za-z0-9_-]{43}$`));
  assert.deepEqual(read, { userId: USER, secretHash: reset.secretHash });
  assert.match(reset.secretHash, /^[0-9a-f]{64}$/);
  assert.equal(reset.expiresAt.toISOString(), "2026-12-24T11:00:00.000Z");
  assert.notEqual(createPasswordReset(USER, NOW).token, reset.token);
  for (const token of [
    "",
    USER,
    `${USER}.`,
    `${USER}.corto`,
    `no-ulid.${"A".repeat(43)}`,
    `${USER}.${"A".repeat(43)}.extra`,
  ]) {
    assert.equal(readPasswordResetToken(token), undefined, token);
  }
});

test("el enlace pendiente se guarda en su partición, reemplaza al anterior si tiene al menos un minuto y vence solo", async () => {
  const { client, inputs } = capturingClient();
  const reset = createPasswordReset(USER, NOW);

  assert.equal(
    await new PasswordResetRepository(
      client,
      "MainTable",
    ).saveUnlessRequestedRecently(reset),
    true,
  );

  const [put] = inputs as PutCommandInput[];
  assert.equal(
    put.ConditionExpression,
    "attribute_not_exists(PK) OR #CreatedAt <= :cooldownEnd",
  );
  assert.deepEqual(put.ExpressionAttributeValues, {
    ":cooldownEnd": 1798106400 - 60,
  });
  assert.deepEqual(put.Item, {
    PK: `PASSWORD_RESET#${USER}`,
    SK: "!",
    ItemType: "PASSWORD_RESET",
    SecretHash: reset.secretHash,
    CreatedAt: 1798106400,
    ExpiresAt: 1798110000,
    DeleteAfter: 1798110000,
  });
  assert.equal(JSON.stringify(put).includes(reset.token), false);

  const recent = capturingClient({
    failure: new ConditionalCheckFailedException({
      message: "reciente",
      $metadata: {},
    }),
  });
  assert.equal(
    await new PasswordResetRepository(
      recent.client,
      "MainTable",
    ).saveUnlessRequestedRecently(reset),
    false,
  );
});

test("los límites por IP de recuperar la contraseña son 3 pedidos cada 10 minutos y 5 intentos por minuto, con su propio prefijo", () => {
  assert.deepEqual(PASSWORD_RESET_SEND_RATE_LIMIT, {
    itemType: "PASSWORD_RESET_SEND_ATTEMPTS",
    maxAttempts: 3,
    windowSeconds: 600,
  });
  assert.deepEqual(PASSWORD_RESET_RATE_LIMIT, {
    itemType: "PASSWORD_RESET_ATTEMPTS",
    maxAttempts: 5,
    windowSeconds: 60,
  });
});

test("gastar el enlace lo borra sólo si el hash coincide y no venció", async () => {
  const { client, inputs } = capturingClient();

  assert.equal(
    await new PasswordResetRepository(client, "MainTable").consume(
      USER,
      "hash",
      NOW,
    ),
    true,
  );
  const [remove] = inputs as DeleteCommandInput[];
  assert.deepEqual(remove.Key, { PK: `PASSWORD_RESET#${USER}`, SK: "!" });
  assert.equal(
    remove.ConditionExpression,
    "#ItemType = :itemType AND #SecretHash = :secretHash AND #ExpiresAt > :now",
  );
  assert.deepEqual(remove.ExpressionAttributeValues, {
    ":itemType": "PASSWORD_RESET",
    ":secretHash": "hash",
    ":now": 1798106400,
  });

  const rejected = capturingClient({
    failure: new ConditionalCheckFailedException({
      message: "no",
      $metadata: {},
    }),
  });
  assert.equal(
    await new PasswordResetRepository(rejected.client, "MainTable").consume(
      USER,
      "hash",
      NOW,
    ),
    false,
  );
});

test("el destinatario se busca por correo en el índice y sólo trae el id y el nombre", async () => {
  const { client, inputs } = capturingClient({
    response: {
      Items: [{ ItemType: "USER", Id: USER, GivenName: "Ana" }],
    },
  });

  const recipient = await new UserRepository(
    client,
    "MainTable",
  ).findPasswordResetRecipient(emailSchema.parse("ana@clinica.pe"));

  assert.deepEqual(recipient, { id: USER, givenName: "Ana" });
  const [query] = inputs as QueryCommandInput[];
  assert.equal(query.IndexName, "GSI1");
  assert.deepEqual(query.ExpressionAttributeValues, {
    ":gsi1pk": "USER_EMAIL#ana@clinica.pe",
  });
  assert.deepEqual(Object.values(query.ExpressionAttributeNames ?? {}).sort(), [
    "GSI1PK",
    "GivenName",
    "Id",
    "ItemType",
  ]);

  const empty = capturingClient({ response: { Items: [] } });
  assert.equal(
    await new UserRepository(
      empty.client,
      "MainTable",
    ).findPasswordResetRecipient(emailSchema.parse("nadie@clinica.pe")),
    undefined,
  );
});

test("el sub de Cognito se lee del ítem del usuario", async () => {
  const { client, inputs } = capturingClient({
    response: { Item: { ItemType: "USER", CognitoSub: "sub-de-ana" } },
  });

  const sub = await new UserRepository(client, "MainTable").findCognitoSub(
    USER,
  );

  assert.equal(sub, "sub-de-ana");
  const [get] = inputs as GetCommandInput[];
  assert.deepEqual(get.Key, { PK: `USER#${USER}`, SK: "!" });
});
