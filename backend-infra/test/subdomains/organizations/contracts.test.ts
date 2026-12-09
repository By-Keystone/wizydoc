import assert from "node:assert/strict";
import { test } from "node:test";
import type { GetCommandInput, QueryCommandInput } from "@aws-sdk/lib-dynamodb";
import { weeklyScheduleSchema } from "../../../src/subdomains/doctors/domain/value-objects/weekly-schedule.vo";
import { fromScheduleToDynamo } from "../../../src/subdomains/doctors/infrastructure/persistence/dynamodb/schedule.mappers";
import { DynamoDBClinicSchedules } from "../../../src/subdomains/organizations/infrastructure/persistence/dynamodb/clinic-schedules";
import { DynamoDBAccountOwners } from "../../../src/subdomains/organizations/infrastructure/persistence/dynamodb/account-owners";
import { DynamoDBClinicOrganizations } from "../../../src/authorization/infrastructure/persistence/dynamodb/clinic-organizations";
import { SessionRepository } from "../../../src/authorization/infrastructure/persistence/dynamodb/session.repository";
import { createOwnerOrganization } from "../../../src/subdomains/organizations/domain/organization.entity";
import {
  fromClinicToDynamo,
  fromMembershipToDynamo,
} from "../../../src/subdomains/organizations/infrastructure/persistence/dynamodb/organization.mappers";
import { createAccount } from "../../../src/subdomains/users/domain/account.entity";
import { fromAccountToDynamo } from "../../../src/subdomains/users/infrastructure/persistence/dynamodb/account.mappers";
import { fromDomainToDynamo } from "../../../src/subdomains/users/infrastructure/persistence/dynamodb/user.mappers";
import { buildUser, COGNITO_SUB, sequenceClient } from "../../fakes";

// `organizations` escribe la sede y las memberships; `authorization` las lee
// con su propio esquema. Ninguno importa al otro: estas pruebas son las únicas
// que ven los dos lados y fallan si se separan.

const user = buildUser();
const { organization, clinic, memberships } = createOwnerOrganization({
  ownerUserId: user.id,
  accountId: user.accountId,
  name: "Consultorio Ana",
  address: "Av. Arequipa 123",
  specialty: "Pediatría",
});

test("la sesión lee, en la partición del usuario, las memberships que escribe organizations", async () => {
  const userItem = fromDomainToDynamo(user);
  const membershipItems = memberships.map(fromMembershipToDynamo);
  for (const item of membershipItems) assert.equal(item.PK, userItem.PK);
  const { client, inputs } = sequenceClient(
    { Items: [{ ItemType: userItem.ItemType, Id: userItem.Id }] },
    { Items: [userItem, ...membershipItems] },
  );

  const session = await new SessionRepository(
    client,
    "MainTable",
  ).findByCognitoSubWithMemberships(COGNITO_SUB);

  const [, partition] = inputs as QueryCommandInput[];
  assert.equal(
    partition?.ExpressionAttributeValues?.[":membership"],
    membershipItems[0]?.ItemType,
  );
  assert.deepEqual(session?.memberships, [
    {
      resourceId: organization.id,
      resourceType: "ORGANIZATION",
      accountId: user.accountId,
      role: "ADMIN",
    },
    {
      resourceId: clinic.id,
      resourceType: "CLINIC",
      accountId: user.accountId,
      role: "DOCTOR",
    },
  ]);
});

test("la policy lee la organización de la sede que escribe organizations, con la misma clave", async () => {
  const clinicItem = fromClinicToDynamo(clinic);
  const { client, inputs } = sequenceClient({ Item: clinicItem });

  const organizationId = await new DynamoDBClinicOrganizations(
    client,
    "MainTable",
  ).findOrganizationId(clinic.id);

  const [get] = inputs as GetCommandInput[];
  assert.deepEqual(get.Key, { PK: clinicItem.PK, SK: clinicItem.SK });
  assert.equal(organizationId, organization.id);
});

test("organizations lee el dueño de la cuenta que crea users, con la misma clave", async () => {
  const account = { ...createAccount(), ownerUserId: user.id };
  const accountItem = fromAccountToDynamo(account);
  const { client, inputs } = sequenceClient({ Item: accountItem });

  const owner = await new DynamoDBAccountOwners(
    client,
    "MainTable",
  ).findOwnerUserId(account.id);

  const [get] = inputs as GetCommandInput[];
  assert.deepEqual(get.Key, { PK: accountItem.PK, SK: accountItem.SK });
  assert.equal(owner, user.id);
});

test("organizations lee, en el índice de la sede, los horarios que escribe doctors", async () => {
  const scheduleItem = fromScheduleToDynamo({
    userId: user.id,
    clinicId: clinic.id,
    accountId: user.accountId,
    weeklySchedule: weeklyScheduleSchema.parse([
      { dayOfWeek: 1, startTime: "09:00", endTime: "13:00" },
    ]),
    updatedAt: new Date("2026-12-09T15:00:00.000Z"),
  });
  const { client, inputs } = sequenceClient({ Items: [scheduleItem] });

  const userIds = await new DynamoDBClinicSchedules(
    client,
    "MainTable",
  ).findScheduledUserIds(clinic.id);

  const [query] = inputs as QueryCommandInput[];
  assert.equal(query.IndexName, "GSI1");
  const values = query.ExpressionAttributeValues ?? {};
  assert.equal(scheduleItem.GSI1PK, values[":clinic"]);
  assert.ok(scheduleItem.GSI1SK.startsWith(String(values[":schedule"])));
  assert.deepEqual(userIds, [user.id]);
});
