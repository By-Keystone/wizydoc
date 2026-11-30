import assert from "node:assert/strict";
import { test } from "node:test";
import type { QueryCommandInput } from "@aws-sdk/lib-dynamodb";
import { createAccount } from "../../../src/subdomains/users/domain/account.entity";
import { fromAccountToDynamo } from "../../../src/subdomains/users/infrastructure/persistence/dynamodb/account.mappers";
import { DynamoDBAccountOverviews } from "../../../src/subdomains/users/infrastructure/persistence/dynamodb/account-overviews";
import { sequenceClient } from "../../fakes";

const OWNER_ID = "01M6MSQWFCK15Q3X04AQEQ0S8Q";
const account = { ...createAccount(), ownerUserId: OWNER_ID };
const accountItem = fromAccountToDynamo(account);
const subscriptionItem = {
  PK: accountItem.PK,
  SK: "SUBSCRIPTION",
  ItemType: "SUBSCRIPTION",
};

const overviewOf = async (...items: unknown[]) => {
  const { client, inputs } = sequenceClient({ Items: items });
  const overview = await new DynamoDBAccountOverviews(
    client,
    "MainTable",
  ).findByAccountId(account.id);
  return { overview, input: inputs[0] as QueryCommandInput };
};

test("la cuenta y su plan se leen en una sola consulta consistente de la partición de la cuenta, con la clave con que el registro la escribe", async () => {
  const { overview, input } = await overviewOf(accountItem, subscriptionItem);

  assert.equal(input.ExpressionAttributeValues?.[":pk"], accountItem.PK);
  assert.equal(input.ConsistentRead, true);
  assert.deepEqual(overview, { ownerUserId: OWNER_ID, hasPlan: true });
});

test("una cuenta sin el ítem SUBSCRIPTION no tiene plan", async () => {
  const { overview } = await overviewOf(accountItem);

  assert.deepEqual(overview, { ownerUserId: OWNER_ID, hasPlan: false });
});

test("sin el ítem de la cuenta, o con otro ItemType, no hay cuenta", async () => {
  assert.equal((await overviewOf()).overview, undefined);
  assert.equal((await overviewOf(subscriptionItem)).overview, undefined);
  assert.equal(
    (await overviewOf({ ...accountItem, ItemType: "OTRO" })).overview,
    undefined,
  );
});
