import assert from "node:assert/strict";
import { test } from "node:test";
import { createSubscription } from "../../../src/subdomains/accounts/domain/subscription.entity";
import { DynamoDBAccountOwners } from "../../../src/subdomains/accounts/infrastructure/persistence/dynamodb/account-owners";
import { fromSubscriptionToDynamo } from "../../../src/subdomains/accounts/infrastructure/persistence/dynamodb/subscription.mappers";
import { createAccount } from "../../../src/subdomains/users/domain/account.entity";
import { fromAccountToDynamo } from "../../../src/subdomains/users/infrastructure/persistence/dynamodb/account.mappers";
import { DynamoDBAccountOverviews } from "../../../src/subdomains/users/infrastructure/persistence/dynamodb/account-overviews";
import { sequenceClient } from "../../fakes";

// `users` crea la cuenta y lee el plan; `accounts` escribe el plan y lee de
// quién es la cuenta. Ninguno importa al otro: estas pruebas son las únicas que
// ven los dos lados y fallan si se separan.

const OWNER_ID = "01M6MSQWFCK15Q3X04AQEQ0S8Q";
const account = { ...createAccount(), ownerUserId: OWNER_ID };
const accountItem = fromAccountToDynamo(account);
const subscriptionItem = fromSubscriptionToDynamo(
  createSubscription({ accountId: account.id, plan: "FREE" }),
);

test("accounts lee el dueño de la cuenta que crea users, con la misma clave", async () => {
  const { client, inputs } = sequenceClient({ Item: accountItem });

  const owner = await new DynamoDBAccountOwners(
    client,
    "MainTable",
  ).findOwnerUserId(account.id);

  assert.equal(owner, OWNER_ID);
  assert.deepEqual((inputs[0] as { Key: unknown }).Key, {
    PK: accountItem.PK,
    SK: accountItem.SK,
  });
});

test("users ve el plan que guarda accounts, en la partición de la cuenta", async () => {
  assert.equal(subscriptionItem.PK, accountItem.PK);
  const { client } = sequenceClient({
    Items: [accountItem, subscriptionItem],
  });

  const overview = await new DynamoDBAccountOverviews(
    client,
    "MainTable",
  ).findByAccountId(account.id);

  assert.deepEqual(overview, { ownerUserId: OWNER_ID, hasPlan: true });
});
