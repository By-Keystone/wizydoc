import assert from "node:assert/strict";
import { test } from "node:test";
import type {
  GetCommandInput,
  UpdateCommandInput,
} from "@aws-sdk/lib-dynamodb";
import type { PersonalData } from "../../../src/subdomains/users/domain/user.entity";
import { fromDomainToDynamo } from "../../../src/subdomains/users/infrastructure/persistence/dynamodb/user.mappers";
import { UserProfileRepository } from "../../../src/subdomains/users/infrastructure/persistence/dynamodb/user-profile.repository";
import { buildUser, sequenceClient } from "../../fakes";

const user = buildUser();
const userItem = fromDomainToDynamo(user);
const personalData = {
  givenName: "Ana",
  familyName: "Pérez",
  phone: "+51987654321",
  treatment: null,
} as unknown as PersonalData;

test("guardar los datos personales actualiza sólo el ítem del usuario, que tiene que existir, con la clave con que el registro lo crea", async () => {
  const { client, inputs } = sequenceClient({});

  await new UserProfileRepository(client, "MainTable").savePersonalData(
    user.id,
    personalData,
  );

  const [update] = inputs as UpdateCommandInput[];
  assert.deepEqual(update.Key, { PK: userItem.PK, SK: userItem.SK });
  assert.equal(update.ConditionExpression, "attribute_exists(PK)");
  assert.deepEqual(update.ExpressionAttributeValues, {
    ":givenName": "Ana",
    ":familyName": "Pérez",
    ":phone": "+51987654321",
    ":treatment": null,
  });
});

test("leer los datos personales hace una lectura consistente del usuario y devuelve lo que haya guardado", async () => {
  const saved = sequenceClient({
    Item: {
      GivenName: "Ana",
      FamilyName: "Pérez",
      Phone: "+51987654321",
      Treatment: "DRA",
    },
  });
  const empty = sequenceClient({ Item: {} });

  const found = await new UserProfileRepository(
    saved.client,
    "MainTable",
  ).findPersonalData(user.id);
  const nothing = await new UserProfileRepository(
    empty.client,
    "MainTable",
  ).findPersonalData(user.id);

  const [get] = saved.inputs as GetCommandInput[];
  assert.deepEqual(get.Key, { PK: userItem.PK, SK: userItem.SK });
  assert.equal(get.ConsistentRead, true);
  assert.deepEqual(found, {
    givenName: "Ana",
    familyName: "Pérez",
    phone: "+51987654321",
    treatment: "DRA",
  });
  assert.deepEqual(nothing, {
    givenName: undefined,
    familyName: undefined,
    phone: undefined,
    treatment: undefined,
  });
});

test("terminar el onboarding guarda la fecha sólo si no estaba, en el ítem del usuario que tiene que existir", async () => {
  const { client, inputs } = sequenceClient({});

  await new UserProfileRepository(client, "MainTable").completeOnboarding(
    user.id,
    new Date("2026-11-30T15:00:00.000Z"),
  );

  const [update] = inputs as UpdateCommandInput[];
  assert.deepEqual(update.Key, { PK: userItem.PK, SK: userItem.SK });
  assert.equal(
    update.UpdateExpression,
    "SET #OnboardingCompletedAt = if_not_exists(#OnboardingCompletedAt, :completedAt)",
  );
  assert.equal(update.ConditionExpression, "attribute_exists(PK)");
  assert.deepEqual(update.ExpressionAttributeValues, {
    ":completedAt": "2026-11-30T15:00:00.000Z",
  });
});
