import assert from "node:assert/strict";
import { test } from "node:test";
import type { QueryCommandInput } from "@aws-sdk/lib-dynamodb";
import type { PatientSummary } from "../../../src/subdomains/appointments/domain/repository/patient-records.repository";
import { DynamoDBPatientRecords } from "../../../src/subdomains/appointments/infrastructure/persistence/dynamodb/patient-records";
import { sequenceClient } from "../../fakes";

const ACCOUNT = "01M6MSQWFCK15Q3X04AQEQ0SA1";
const PATIENT = "01M6MSQWFCK15Q3X04AQEQ0P02";
const OLDER = "01M6MSQWFCK15Q3X04AQEQ0P01";

const patientItem = (id: string) => ({
  ItemType: "PATIENT",
  Id: id,
  Name: "Lucía",
  LastName: "Torres",
  Email: "lucia@example.com",
  Phone: "+51987654321",
  DocumentType: "DNI",
  DocumentNumber: "12345678",
  BirthDate: "1990-05-04",
});

const collect = async (patients: AsyncIterable<PatientSummary>) => {
  const all: PatientSummary[] = [];
  for await (const patient of patients) all.push(patient);
  return all;
};

test("las fichas salen del índice de su cuenta, de la más nueva a la más antigua, sólo las fichas y por páginas", async () => {
  const { client, inputs } = sequenceClient(
    {
      Items: [patientItem(PATIENT), { ItemType: "ORGANIZATION", Id: "org" }],
      LastEvaluatedKey: { PK: "siguiente" },
    },
    { Items: [patientItem(OLDER)] },
  );

  const found = await collect(
    new DynamoDBPatientRecords(client, "MainTable").accountPatients(ACCOUNT),
  );

  assert.deepEqual(
    found.map(({ id }) => id),
    [PATIENT, OLDER],
  );
  assert.deepEqual(found[0], {
    id: PATIENT,
    name: "Lucía",
    lastName: "Torres",
    email: "lucia@example.com",
    phone: "+51987654321",
    documentType: "DNI",
    documentNumber: "12345678",
    birthDate: "1990-05-04",
  });
  const [first, second] = inputs as QueryCommandInput[];
  assert.equal(first.IndexName, "GSI1");
  assert.equal(first.ScanIndexForward, false);
  assert.deepEqual(first.ExpressionAttributeValues, {
    ":account": `ACCOUNT#${ACCOUNT}`,
    ":prefix": "PATIENT#",
  });
  assert.doesNotMatch(
    first.ProjectionExpression ?? "",
    /Allergies|BloodType|Background|Medications/,
  );
  assert.deepEqual(second.ExclusiveStartKey, { PK: "siguiente" });
});

test("con una página pedida, las fichas empiezan en la anterior a ella", async () => {
  const { client, inputs } = sequenceClient({
    Items: [patientItem(PATIENT), patientItem(OLDER)],
  });

  const found = await collect(
    new DynamoDBPatientRecords(client, "MainTable").accountPatients(
      ACCOUNT,
      PATIENT,
    ),
  );

  assert.deepEqual(
    found.map(({ id }) => id),
    [OLDER],
  );
  const [query] = inputs as QueryCommandInput[];
  assert.match(
    query.KeyConditionExpression ?? "",
    /BETWEEN :prefix AND :before/,
  );
  assert.equal(
    query.ExpressionAttributeValues?.[":before"],
    `PATIENT#${PATIENT}`,
  );
});

test("las citas de un paciente salen de su índice, con su sede, organización, estado e instante", async () => {
  const { client, inputs } = sequenceClient({
    Items: [
      {
        ItemType: "APPOINTMENT",
        ClinicId: "01M6MSQWFCK15Q3X04AQEQ0SC1",
        OrganizationId: "01M6MSQWFCK15Q3X04AQEQ0SB1",
        Status: "PENDING",
        ScheduledAt: "2026-12-28T15:00:00.000Z",
      },
    ],
  });

  const found = await new DynamoDBPatientRecords(
    client,
    "MainTable",
  ).findAppointmentsOf(PATIENT);

  const [query] = inputs as QueryCommandInput[];
  assert.equal(query.IndexName, "GSI2");
  assert.deepEqual(query.ExpressionAttributeValues, {
    ":patient": `PATIENT#${PATIENT}`,
    ":prefix": "APPOINTMENT#",
  });
  assert.deepEqual(found, [
    {
      clinicId: "01M6MSQWFCK15Q3X04AQEQ0SC1",
      organizationId: "01M6MSQWFCK15Q3X04AQEQ0SB1",
      status: "PENDING",
      scheduledAt: new Date("2026-12-28T15:00:00.000Z"),
    },
  ]);
});
