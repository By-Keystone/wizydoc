import assert from "node:assert/strict";
import { test } from "node:test";
import { ConditionalCheckFailedException } from "@aws-sdk/client-dynamodb";
import type { GetCommandInput, PutCommandInput } from "@aws-sdk/lib-dynamodb";
import { createSubscription } from "../../../src/subdomains/accounts/domain/subscription.entity";
import { SubscriptionRepository } from "../../../src/subdomains/accounts/infrastructure/persistence/dynamodb/subscription.repository";
import { capturingClient, sequenceClient } from "../../fakes";

const ACCOUNT_ID = "01M6MSQWFCK15Q3X04AQEQ0S8Q";
const NOW = new Date("2026-11-30T15:00:00.000Z");
const subscription = createSubscription(
  { accountId: ACCOUNT_ID, plan: "FREE" },
  NOW,
);

test("el plan se guarda en la partición de la cuenta, indexado por plan, y sólo si la cuenta no tenía uno", async () => {
  const { client, inputs } = sequenceClient({});

  const created = await new SubscriptionRepository(
    client,
    "MainTable",
  ).createIfAbsent(subscription);

  const [put] = inputs as PutCommandInput[];
  assert.equal(created, true);
  assert.equal(put.ConditionExpression, "attribute_not_exists(PK)");
  assert.deepEqual(put.Item, {
    PK: `ACCOUNT#${ACCOUNT_ID}`,
    SK: "SUBSCRIPTION",
    ItemType: "SUBSCRIPTION",
    Plan: "FREE",
    CreatedAt: "2026-11-30T15:00:00.000Z",
    GSI1PK: "PLAN#FREE",
    GSI1SK: `ACCOUNT#${ACCOUNT_ID}`,
  });
});

test("si la cuenta ya tenía plan, guardar no lo pisa y responde false", async () => {
  const { client } = capturingClient({
    failure: new ConditionalCheckFailedException({
      message: "x",
      $metadata: {},
    }),
  });

  const created = await new SubscriptionRepository(
    client,
    "MainTable",
  ).createIfAbsent(subscription);

  assert.equal(created, false);
});

test("el plan de la cuenta se lee con lectura consistente, y sin el ítem SUBSCRIPTION no hay plan", async () => {
  const found = sequenceClient({
    Item: { ItemType: "SUBSCRIPTION", Plan: "CONSULTORIO" },
  });
  const missing = sequenceClient({});

  const plan = await new SubscriptionRepository(
    found.client,
    "MainTable",
  ).findPlan(ACCOUNT_ID);
  const none = await new SubscriptionRepository(
    missing.client,
    "MainTable",
  ).findPlan(ACCOUNT_ID);

  const [get] = found.inputs as GetCommandInput[];
  assert.deepEqual(get.Key, {
    PK: `ACCOUNT#${ACCOUNT_ID}`,
    SK: "SUBSCRIPTION",
  });
  assert.equal(get.ConsistentRead, true);
  assert.equal(plan, "CONSULTORIO");
  assert.equal(none, undefined);
});
