import assert from "node:assert/strict";
import { test } from "node:test";
import type { GetCommandInput } from "@aws-sdk/lib-dynamodb";
import { idempotencyKey } from "../../src/idempotency/idempotency-key";
import {
  IdempotencyRecords,
  idempotencyRecordPut,
} from "../../src/idempotency/idempotency-records";
import { sequenceClient } from "../fakes";

const scope = {
  route: "POST /api/organizations",
  accountId: "01M6MSQWFCK15Q3X04AQEQ0S8Q",
  userId: "01M6MSQWFCK15Q3X04AQEQ0SFY",
};
const input = { name: "Consultorio Ana", address: "Av. Arequipa 123" };
const NOW = new Date("2026-11-30T15:00:00.000Z");
const NOW_SECONDS = Math.floor(NOW.getTime() / 1000);

test("el mismo pedido da la misma clave, aunque los campos lleguen en otro orden", () => {
  assert.equal(
    idempotencyKey(scope, input),
    idempotencyKey(scope, { address: input.address, name: input.name }),
  );
  assert.match(idempotencyKey(scope, input), /^[0-9a-f]{64}$/);
});

test("otra ruta, otra cuenta, otro usuario u otro dato dan otra clave", () => {
  const key = idempotencyKey(scope, input);

  for (const other of [
    idempotencyKey({ ...scope, route: "POST /api/otra" }, input),
    idempotencyKey(
      { ...scope, accountId: "01M6MSQWFCK15Q3X04AQEQ0SC1" },
      input,
    ),
    idempotencyKey({ ...scope, userId: "01M6MSQWFCK15Q3X04AQEQ0SC1" }, input),
    idempotencyKey(scope, { ...input, name: "Consultorio Lucía" }),
  ]) {
    assert.notEqual(other, key);
  }
});

test("el registro del pedido guarda sólo la respuesta, vence a las 24 horas y sólo se escribe si no hay uno vigente", () => {
  const { Put } = idempotencyRecordPut(
    "MainTable",
    "abc",
    { organizationId: "01M6MSQWFCK15Q3X04AQEQ0SB0" },
    NOW,
  );

  assert.deepEqual(Put.Item, {
    PK: "IDEMPOTENCY#abc",
    SK: "!",
    ItemType: "IDEMPOTENCY",
    Response: { organizationId: "01M6MSQWFCK15Q3X04AQEQ0SB0" },
    DeleteAfter: NOW_SECONDS + 24 * 60 * 60,
  });
  assert.equal(
    Put.ConditionExpression,
    "attribute_not_exists(PK) OR #DeleteAfter < :now",
  );
  assert.deepEqual(Put.ExpressionAttributeValues, { ":now": NOW_SECONDS });
});

test("la respuesta guardada se lee con lectura consistente, y uno vencido o de otro tipo no cuenta", async () => {
  const record = {
    ItemType: "IDEMPOTENCY",
    Response: { organizationId: "01M6MSQWFCK15Q3X04AQEQ0SB0" },
    DeleteAfter: NOW_SECONDS + 60,
  };
  const found = sequenceClient({ Item: record });

  const response = await new IdempotencyRecords(
    found.client,
    "MainTable",
  ).findResponse("abc", NOW);
  const expired = await new IdempotencyRecords(
    sequenceClient({ Item: { ...record, DeleteAfter: NOW_SECONDS - 1 } })
      .client,
    "MainTable",
  ).findResponse("abc", NOW);
  const otherType = await new IdempotencyRecords(
    sequenceClient({ Item: { ...record, ItemType: "OTRO" } }).client,
    "MainTable",
  ).findResponse("abc", NOW);

  const [get] = found.inputs as GetCommandInput[];
  assert.deepEqual(get.Key, { PK: "IDEMPOTENCY#abc", SK: "!" });
  assert.equal(get.ConsistentRead, true);
  assert.deepEqual(response, record.Response);
  assert.equal(expired, undefined);
  assert.equal(otherType, undefined);
});
