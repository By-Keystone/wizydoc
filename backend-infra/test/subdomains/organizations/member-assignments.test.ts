import assert from "node:assert/strict";
import { test } from "node:test";
import { TransactionCanceledException } from "@aws-sdk/client-dynamodb";
import type { TransactWriteCommandInput } from "@aws-sdk/lib-dynamodb";
import type { NewInvitee } from "../../../src/subdomains/organizations/domain/repository/member-assignments.repository";
import { DynamoDBMemberAssignments } from "../../../src/subdomains/organizations/infrastructure/persistence/dynamodb/member-assignments";
import { capturingClient } from "../../fakes";

const ACCOUNT = "01M6MSQWFCK15Q3X04AQEQ0SA1";
const CLINIC = "01M6MSQWFCK15Q3X04AQEQ0SC1";
const OTHER_CLINIC = "01M6MSQWFCK15Q3X04AQEQ0SC2";
const USER = "01M6MSQWFCK15Q3X04AQEQ0U01";

const INVITEE: NewInvitee = {
  id: USER,
  accountId: ACCOUNT,
  email: "rosa@clinica.pe",
  name: "Rosa",
  lastName: "Quispe",
  phone: "+51911222333",
  cognitoSub: "sub-rosa",
  createdAt: new Date("2026-12-20T15:00:00.000Z"),
};

test("una invitación nueva guarda a la persona y su membership en una sola transacción, sólo si no existían", async () => {
  const { client, inputs } = capturingClient();

  const result = await new DynamoDBMemberAssignments(client, "MainTable").save({
    newInvitee: INVITEE,
    changes: [
      {
        membership: {
          userId: USER,
          resourceId: CLINIC,
          resourceType: "CLINIC",
          accountId: ACCOUNT,
          role: "DOCTOR",
          specialties: ["Pediatría"],
        },
        previousRole: null,
      },
    ],
  });

  assert.equal(result, "saved");
  const [transaction] = inputs as TransactWriteCommandInput[];
  const [person, membership] = transaction?.TransactItems ?? [];
  assert.deepEqual(person?.Put?.Item, {
    PK: `USER#${USER}`,
    SK: "!",
    ItemType: "USER",
    GSI1PK: "USER_EMAIL#rosa@clinica.pe",
    GSI1SK: "!",
    GSI2PK: "COGNITO#sub-rosa",
    GSI2SK: "!",
    Id: USER,
    Email: "rosa@clinica.pe",
    Confirmed: true,
    AccountId: ACCOUNT,
    CognitoSub: "sub-rosa",
    GivenName: "Rosa",
    FamilyName: "Quispe",
    Phone: "+51911222333",
    OnboardingCompletedAt: "2026-12-20T15:00:00.000Z",
    PasswordPending: true,
  });
  assert.equal(person?.Put?.ConditionExpression, "attribute_not_exists(#PK)");
  assert.equal(membership?.Put?.Item?.SK, `MEMBERSHIP#${CLINIC}`);
  assert.deepEqual(membership?.Put?.Item?.Specialties, ["Pediatría"]);
  assert.equal(
    membership?.Put?.ConditionExpression,
    "attribute_not_exists(#PK)",
  );
});

test("cambiar un rol se condiciona al rol leído, y quitar una membership también", async () => {
  const { client, inputs } = capturingClient();

  await new DynamoDBMemberAssignments(client, "MainTable").save({
    changes: [
      {
        membership: {
          userId: USER,
          resourceId: CLINIC,
          resourceType: "CLINIC",
          accountId: ACCOUNT,
          role: "DOCTOR",
          specialties: ["Cardiología"],
        },
        previousRole: "USER",
      },
    ],
    removals: [{ userId: USER, resourceId: OTHER_CLINIC, role: "DOCTOR" }],
  });

  const [transaction] = inputs as TransactWriteCommandInput[];
  const [change, removal] = transaction?.TransactItems ?? [];
  assert.equal(change?.Put?.ConditionExpression, "#Role = :previousRole");
  assert.deepEqual(change?.Put?.ExpressionAttributeValues, {
    ":previousRole": "USER",
  });
  assert.deepEqual(removal?.Delete?.Key, {
    PK: `USER#${USER}`,
    SK: `MEMBERSHIP#${OTHER_CLINIC}`,
  });
  assert.deepEqual(removal?.Delete?.ExpressionAttributeValues, {
    ":role": "DOCTOR",
  });
});

test("si otro pedido cambió algo antes de escribir, no se guarda nada y se avisa el conflicto", async () => {
  const { client } = capturingClient({
    failure: new TransactionCanceledException({
      message: "cancelada",
      $metadata: {},
      CancellationReasons: [
        { Code: "None" },
        { Code: "ConditionalCheckFailed" },
      ],
    }),
  });

  assert.equal(
    await new DynamoDBMemberAssignments(client, "MainTable").save({
      newInvitee: INVITEE,
      changes: [],
    }),
    "conflict",
  );

  const failing = capturingClient({ failure: new Error("DynamoDB caído") });
  await assert.rejects(
    new DynamoDBMemberAssignments(failing.client, "MainTable").save({
      newInvitee: INVITEE,
      changes: [],
    }),
    /DynamoDB caído/,
  );

  // Sin nada que escribir, no llama a DynamoDB.
  const empty = capturingClient();
  assert.equal(
    await new DynamoDBMemberAssignments(empty.client, "MainTable").save({
      changes: [],
    }),
    "saved",
  );
  assert.equal(empty.inputs.length, 0);
});
