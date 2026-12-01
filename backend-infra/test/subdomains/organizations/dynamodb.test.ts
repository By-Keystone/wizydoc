import assert from "node:assert/strict";
import { test } from "node:test";
import {
  TransactionCanceledException,
  TransactionConflictException,
} from "@aws-sdk/client-dynamodb";
import type { TransactWriteCommandInput } from "@aws-sdk/lib-dynamodb";
import { createOwnerOrganization } from "../../../src/subdomains/organizations/domain/organization.entity";
import { OrganizationRepository } from "../../../src/subdomains/organizations/infrastructure/persistence/dynamodb/organization.repository";
import { capturingClient, sequenceClient } from "../../fakes";

const OWNER_ID = "01M6MSQWFCK15Q3X04AQEQ0SFY";
const ACCOUNT_ID = "01M6MSQWFCK15Q3X04AQEQ0S8Q";
const NOW = new Date("2026-11-30T15:00:00.000Z");
const ownerOrganization = createOwnerOrganization(
  {
    ownerUserId: OWNER_ID,
    accountId: ACCOUNT_ID,
    name: "Consultorio Ana",
    address: "Av. Arequipa 123",
    specialty: "Pediatría",
  },
  NOW,
);
const { organization, clinic } = ownerOrganization;

const canceled = (codes: string[]) =>
  new TransactionCanceledException({
    message: "x",
    $metadata: {},
    CancellationReasons: codes.map((Code) => ({ Code })),
  });

test("la organización, la sede, las dos memberships del dueño y el registro del pedido se escriben en una sola transacción, sin pisar nada", async () => {
  const { client, inputs } = sequenceClient({});

  const outcome = await new OrganizationRepository(
    client,
    "MainTable",
  ).createOwnerOrganization(ownerOrganization, { key: "abc", now: NOW });

  const [{ TransactItems = [] }] = inputs as TransactWriteCommandInput[];
  const items = TransactItems.map(({ Put }) => Put?.Item);
  assert.equal(outcome, "created");
  assert.deepEqual(
    items.map((item) => [item?.PK, item?.SK, item?.ItemType]),
    [
      [`ORG#${organization.id}`, "!", "ORGANIZATION"],
      [`CLINIC#${clinic.id}`, "!", "CLINIC"],
      [`USER#${OWNER_ID}`, `MEMBERSHIP#${organization.id}`, "MEMBERSHIP"],
      [`USER#${OWNER_ID}`, `MEMBERSHIP#${clinic.id}`, "MEMBERSHIP"],
      ["IDEMPOTENCY#abc", "!", "IDEMPOTENCY"],
    ],
  );
  for (const { Put } of TransactItems.slice(0, 4)) {
    assert.equal(Put?.ConditionExpression, "attribute_not_exists(PK)");
  }
  assert.deepEqual(items[4]?.Response, {
    organizationId: organization.id,
    clinicId: clinic.id,
  });
});

test("los ítems de la organización y la sede quedan indexados por cuenta y por organización, y las memberships por recurso", async () => {
  const { client, inputs } = sequenceClient({});

  await new OrganizationRepository(client, "MainTable").createOwnerOrganization(
    ownerOrganization,
    { key: "abc", now: NOW },
  );

  const [{ TransactItems = [] }] = inputs as TransactWriteCommandInput[];
  const [orgItem, clinicItem, adminItem, doctorItem] = TransactItems.map(
    ({ Put }) => Put?.Item ?? {},
  );
  assert.deepEqual(
    [orgItem.GSI1PK, orgItem.GSI1SK],
    [`ACCOUNT#${ACCOUNT_ID}`, `ORG#${organization.id}`],
  );
  assert.deepEqual(
    [clinicItem.GSI1PK, clinicItem.GSI2PK, clinicItem.Address],
    [`ORG#${organization.id}`, `ACCOUNT#${ACCOUNT_ID}`, "Av. Arequipa 123"],
  );
  assert.deepEqual(
    [adminItem.Role, adminItem.GSI1PK, adminItem.GSI1SK, adminItem.Specialties],
    ["ADMIN", `ORG#${organization.id}`, `MEMBER#${OWNER_ID}`, undefined],
  );
  assert.deepEqual(
    [doctorItem.Role, doctorItem.GSI1PK, doctorItem.Specialties],
    ["DOCTOR", `CLINIC#${clinic.id}`, ["Pediatría"]],
  );
});

test("si el registro del pedido ya existe, la transacción no escribe nada y el pedido es repetido", async () => {
  const { client } = capturingClient({
    failure: canceled([
      "None",
      "None",
      "None",
      "None",
      "ConditionalCheckFailed",
    ]),
  });

  const outcome = await new OrganizationRepository(
    client,
    "MainTable",
  ).createOwnerOrganization(ownerOrganization, { key: "abc", now: NOW });

  assert.equal(outcome, "repeated");
});

test("si choca con un pedido idéntico en curso, el pedido queda en curso", async () => {
  for (const failure of [
    canceled(["None", "None", "None", "None", "TransactionConflict"]),
    new TransactionConflictException({ message: "x", $metadata: {} }),
  ]) {
    const { client } = capturingClient({ failure });

    const outcome = await new OrganizationRepository(
      client,
      "MainTable",
    ).createOwnerOrganization(ownerOrganization, { key: "abc", now: NOW });

    assert.equal(outcome, "in-flight");
  }
});

test("cualquier otro error de DynamoDB se propaga", async () => {
  const { client } = capturingClient({ failure: new Error("Throttling") });

  await assert.rejects(
    new OrganizationRepository(client, "MainTable").createOwnerOrganization(
      ownerOrganization,
      { key: "abc", now: NOW },
    ),
    /Throttling/,
  );
});
