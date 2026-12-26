import assert from "node:assert/strict";
import { test } from "node:test";
import { ConditionalCheckFailedException } from "@aws-sdk/client-dynamodb";
import type {
  GetCommandInput,
  QueryCommandInput,
  UpdateCommandInput,
} from "@aws-sdk/lib-dynamodb";
import type { PatientSummary } from "../../../src/subdomains/appointments/domain/repository/patient-records.repository";
import { DynamoDBPatientRecords } from "../../../src/subdomains/appointments/infrastructure/persistence/dynamodb/patient-records";
import { capturingClient, sequenceClient } from "../../fakes";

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
        Id: "01M6MSQWFCK15Q3X04AQEQ0SA1",
        ClinicId: "01M6MSQWFCK15Q3X04AQEQ0SC1",
        DoctorUserId: "01M6MSQWFCK15Q3X04AQEQ0SD1",
        Specialty: "Cardiología",
        DurationMinutes: 30,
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
      id: "01M6MSQWFCK15Q3X04AQEQ0SA1",
      clinicId: "01M6MSQWFCK15Q3X04AQEQ0SC1",
      doctorUserId: "01M6MSQWFCK15Q3X04AQEQ0SD1",
      specialty: "Cardiología",
      durationMinutes: 30,
      organizationId: "01M6MSQWFCK15Q3X04AQEQ0SB1",
      status: "PENDING",
      scheduledAt: new Date("2026-12-28T15:00:00.000Z"),
    },
  ]);
});

test("la ficha se lee por su clave, con la cuenta y los datos de salud, y lo que nunca se editó queda vacío", async () => {
  const { client, inputs } = sequenceClient(
    {
      Item: {
        ...patientItem(PATIENT),
        AccountId: ACCOUNT,
        CreatedAt: "2026-10-01T15:00:00.000Z",
        BloodType: "O+",
        Allergies: ["Penicilina"],
        AllergiesReviewedAt: "2026-11-02T14:00:00.000Z",
      },
    },
    { Item: { ...patientItem(OLDER), ItemType: "PATIENT_DOCUMENT" } },
  );
  const records = new DynamoDBPatientRecords(client, "MainTable");

  const found = await records.findPatient(PATIENT);
  const [get] = inputs as GetCommandInput[];
  assert.deepEqual(get.Key, { PK: `PATIENT#${PATIENT}`, SK: "!" });
  assert.deepEqual(found, {
    id: PATIENT,
    accountId: ACCOUNT,
    name: "Lucía",
    lastName: "Torres",
    email: "lucia@example.com",
    phone: "+51987654321",
    documentType: "DNI",
    documentNumber: "12345678",
    birthDate: "1990-05-04",
    sex: null,
    emergencyContact: null,
    insurer: null,
    bloodType: "O+",
    allergies: ["Penicilina"],
    background: null,
    medications: null,
    allergiesReviewedAt: new Date("2026-11-02T14:00:00.000Z"),
    updatedAt: new Date("2026-10-01T15:00:00.000Z"),
    updatedBy: null,
  });
  // Otro tipo de ítem en esa clave no es una ficha.
  assert.equal(await records.findPatient(OLDER), undefined);
});

test("editar la ficha cambia sólo lo que llega, borra lo vacío y escribe sólo si sigue siendo de la cuenta", async () => {
  const { client, inputs } = capturingClient();
  const records = new DynamoDBPatientRecords(client, "MainTable");

  const updated = await records.updatePatient(
    PATIENT,
    ACCOUNT,
    {
      name: "Lucía María",
      birthDate: null,
      allergies: [],
      insurer: "Rimac",
      allergiesReview: "stamp",
    },
    {
      by: "01M6MSQWFCK15Q3X04AQEQ0SU1",
      at: new Date("2026-12-20T15:00:00.000Z"),
    },
  );

  assert.equal(updated, true);
  const [update] = inputs as UpdateCommandInput[];
  assert.deepEqual(update.Key, { PK: `PATIENT#${PATIENT}`, SK: "!" });
  assert.equal(
    update.UpdateExpression,
    "SET #UpdatedAt = :at, #UpdatedBy = :by, #Name = :Name, #Insurer = :Insurer, #Allergies = :Allergies, #AllergiesReviewedAt = if_not_exists(#AllergiesReviewedAt, :at) REMOVE #BirthDate",
  );
  assert.equal(
    update.ConditionExpression,
    "#ItemType = :type AND #AccountId = :account",
  );
  assert.deepEqual(update.ExpressionAttributeValues, {
    ":type": "PATIENT",
    ":account": ACCOUNT,
    ":at": "2026-12-20T15:00:00.000Z",
    ":by": "01M6MSQWFCK15Q3X04AQEQ0SU1",
    ":Name": "Lucía María",
    ":Insurer": "Rimac",
    ":Allergies": [],
  });
});

test("desmarcar la revisión la borra, y una ficha que ya no es de la cuenta no se escribe", async () => {
  const { client, inputs } = capturingClient();
  await new DynamoDBPatientRecords(client, "MainTable").updatePatient(
    PATIENT,
    ACCOUNT,
    { allergiesReview: "clear" },
    { by: "01M6MSQWFCK15Q3X04AQEQ0SU1", at: new Date() },
  );
  assert.match(
    (inputs[0] as UpdateCommandInput).UpdateExpression ?? "",
    / REMOVE #AllergiesReviewedAt$/,
  );

  const lost = capturingClient({
    failure: new ConditionalCheckFailedException({
      message: "otra cuenta",
      $metadata: {},
    }),
  });
  assert.equal(
    await new DynamoDBPatientRecords(lost.client, "MainTable").updatePatient(
      PATIENT,
      ACCOUNT,
      { name: "Ana" },
      { by: "01M6MSQWFCK15Q3X04AQEQ0SU1", at: new Date() },
    ),
    false,
  );
});
