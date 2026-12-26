import assert from "node:assert/strict";
import { test } from "node:test";
import {
  ConditionalCheckFailedException,
  TransactionCanceledException,
} from "@aws-sdk/client-dynamodb";
import type {
  GetCommandInput,
  QueryCommandInput,
  TransactWriteCommandInput,
  UpdateCommandInput,
} from "@aws-sdk/lib-dynamodb";
import { createAppointment } from "../../../src/subdomains/appointments/domain/appointment.entity";
import {
  createPatient,
  documentNumberSchema,
} from "../../../src/subdomains/appointments/domain/patient.entity";
import type { Booking } from "../../../src/subdomains/appointments/domain/repository/appointment.repository";
import { DynamoDBBookingDirectory } from "../../../src/subdomains/appointments/infrastructure/persistence/dynamodb/booking-directory";
import { DynamoDBClinicDay } from "../../../src/subdomains/appointments/infrastructure/persistence/dynamodb/clinic-day";
import {
  fromAppointmentToDynamo,
  fromDynamoToAppointment,
} from "../../../src/subdomains/appointments/infrastructure/persistence/dynamodb/appointment.mappers";
import { visitorIdSchema } from "../../../src/subdomains/appointments/domain/visitor-id";
import { DynamoDBMissedBookings } from "../../../src/subdomains/appointments/infrastructure/persistence/dynamodb/missed-bookings";
import { AppointmentRepository } from "../../../src/subdomains/appointments/infrastructure/persistence/dynamodb/appointment.repository";
import { capturingClient, sequenceClient } from "../../fakes";

const ACCOUNT = "01M6MSQWFCK15Q3X04AQEQ0SA1";
const CLINIC = "01M6MSQWFCK15Q3X04AQEQ0SC1";
const DOCTOR = "01M6MSQWFCK15Q3X04AQEQ0SD1";
const NOW = new Date("2026-12-09T15:00:00.000Z");
const document = {
  type: "DNI" as const,
  number: documentNumberSchema.parse("12345678"),
};

const newPatient = createPatient(
  ACCOUNT,
  {
    name: "Lucía",
    lastName: "Torres",
    document,
    phone: "+51987654321",
    email: "lucia@example.com",
    birthDate: "1990-05-04",
  },
  NOW,
);

const appointment = createAppointment(
  {
    accountId: ACCOUNT,
    organizationId: "01M6MSQWFCK15Q3X04AQEQ0SB1",
    clinicId: CLINIC,
    doctorUserId: DOCTOR,
    patientId: newPatient.id,
    specialty: "Pediatría",
    wall: { date: "2026-12-15", time: "09:00" },
  },
  NOW,
);

const booking = (overrides: Partial<Booking> = {}): Booking => ({
  appointment,
  document,
  newPatient,
  monthlyCap: 10,
  ...overrides,
});

const canceled = (codes: string[]) =>
  new TransactionCanceledException({
    message: "Transaction cancelled",
    $metadata: {},
    CancellationReasons: codes.map((Code) => ({ Code })),
  });

const transactionOf = async (input: Booking) => {
  const { client, inputs } = capturingClient();
  const outcome = await new AppointmentRepository(client, "MainTable").book(
    input,
  );
  const [transaction] = inputs as TransactWriteCommandInput[];
  return { outcome, items: transaction.TransactItems ?? [] };
};

const outcomeWhen = (codes: string[], input = booking()) =>
  new AppointmentRepository(
    capturingClient({ failure: canceled(codes) }).client,
    "MainTable",
  ).book(input);

test("con una ficha nueva, la ficha, su documento, el horario, el mes y la cita van en una transacción, sin pisar nada", async () => {
  const { outcome, items } = await transactionOf(booking());

  assert.equal(outcome, "booked");
  assert.deepEqual(
    items.map((item) => item.Put?.Item?.PK ?? item.Update?.Key?.PK),
    [
      `PATIENT#${newPatient.id}`,
      `PATIENT_DOCUMENT#${ACCOUNT}#DNI#12345678`,
      `SLOT#${CLINIC}#${DOCTOR}#2026-12-15T09:00`,
      `BOOKINGS#${ACCOUNT}#2026-12`,
      `APPOINTMENT#${appointment.id}`,
    ],
  );
  for (const item of items.filter(({ Put }) => Put)) {
    assert.equal(item.Put?.ConditionExpression, "attribute_not_exists(PK)");
  }
});

test("la cita queda en la agenda de la sede y en el historial del paciente, ordenada por su instante", async () => {
  const { items } = await transactionOf(booking());

  const item = items.at(-1)?.Put?.Item ?? {};
  assert.deepEqual(
    {
      GSI1PK: item.GSI1PK,
      GSI1SK: item.GSI1SK,
      GSI2PK: item.GSI2PK,
      Status: item.Status,
      WallDate: item.WallDate,
      WallTime: item.WallTime,
      ScheduledAt: item.ScheduledAt,
    },
    {
      GSI1PK: `CLINIC#${CLINIC}`,
      GSI1SK: `APPOINTMENT#2026-12-15T14:00:00.000Z#${appointment.id}`,
      GSI2PK: `PATIENT#${newPatient.id}`,
      Status: "PENDING",
      WallDate: "2026-12-15",
      WallTime: "09:00",
      ScheduledAt: "2026-12-15T14:00:00.000Z",
    },
  );
});

test("con una ficha que ya existe, no se escribe la ficha: sólo se comprueba que el documento sigue apuntando a ella", async () => {
  const { items } = await transactionOf(booking({ newPatient: undefined }));

  assert.equal(items.length, 4);
  const [check] = items;
  assert.deepEqual(check.ConditionCheck?.Key, {
    PK: `PATIENT_DOCUMENT#${ACCOUNT}#DNI#12345678`,
    SK: "!",
  });
  assert.equal(
    check.ConditionCheck?.ConditionExpression,
    "#PatientId = :patientId",
  );
  assert.deepEqual(check.ConditionCheck?.ExpressionAttributeValues, {
    ":patientId": newPatient.id,
  });
});

test("el mes suma uno sólo por debajo del tope, y sin tope suma siempre", async () => {
  const withCap = (await transactionOf(booking())).items[3].Update;
  const withoutCap = (await transactionOf(booking({ monthlyCap: null })))
    .items[3].Update;

  assert.match(withCap?.UpdateExpression ?? "", /^ADD #Count :one/);
  assert.equal(
    withCap?.ConditionExpression,
    "(attribute_not_exists(#Count) AND :zero < :cap) OR #Count < :cap",
  );
  assert.equal(withCap?.ExpressionAttributeValues?.[":cap"], 10);
  assert.equal(withoutCap?.ConditionExpression, undefined);
  assert.equal(withoutCap?.ExpressionAttributeValues?.[":cap"], undefined);
});

test("si falla la condición del mes es «tope alcanzado», aunque el horario también esté tomado", async () => {
  assert.equal(
    await outcomeWhen([
      "None",
      "None",
      "ConditionalCheckFailed",
      "ConditionalCheckFailed",
      "None",
    ]),
    "cap-reached",
  );
});

test("si el horario ya existe es «horario tomado»; si otra reserva lo está escribiendo, es un choque que se reintenta", async () => {
  assert.equal(
    await outcomeWhen([
      "None",
      "None",
      "ConditionalCheckFailed",
      "None",
      "None",
    ]),
    "slot-taken",
  );
  assert.equal(
    await outcomeWhen(["None", "None", "TransactionConflict", "None", "None"]),
    "conflict",
  );
});

test("si otra reserva escribe a la vez la misma ficha o el mismo mes, es un choque que se reintenta", async () => {
  assert.equal(
    await outcomeWhen([
      "ConditionalCheckFailed",
      "None",
      "None",
      "None",
      "None",
    ]),
    "conflict",
  );
  assert.equal(
    await outcomeWhen(
      ["ConditionalCheckFailed", "None", "None", "None"],
      booking({ newPatient: undefined }),
    ),
    "conflict",
  );
  assert.equal(
    await outcomeWhen(["None", "None", "None", "TransactionConflict", "None"]),
    "conflict",
  );
});

test("cualquier otro error de DynamoDB se propaga", async () => {
  const failure = new Error("DynamoDB no disponible");
  const repository = new AppointmentRepository(
    capturingClient({ failure }).client,
    "MainTable",
  );

  await assert.rejects(repository.book(booking()), failure);
});

test("la ficha de un documento se busca por su clave, con lectura consistente", async () => {
  const { client, inputs } = capturingClient({
    response: {
      Item: { ItemType: "PATIENT_DOCUMENT", PatientId: newPatient.id },
    },
  });

  const patientId = await new AppointmentRepository(
    client,
    "MainTable",
  ).findPatientId(ACCOUNT, document);

  const [get] = inputs as GetCommandInput[];
  assert.deepEqual(get.Key, {
    PK: `PATIENT_DOCUMENT#${ACCOUNT}#DNI#12345678`,
    SK: "!",
  });
  assert.equal(get.ConsistentRead, true);
  assert.equal(patientId, newPatient.id);
});

test("las citas que ocupan el horario salen del índice de la sede en [desde, hasta), sólo las del médico y con estado que bloquea", async () => {
  const from = new Date("2026-12-15T05:00:00.000Z");
  const to = new Date("2026-12-16T05:00:00.000Z");
  const item = (overrides: object) => ({
    ItemType: "APPOINTMENT",
    DoctorUserId: DOCTOR,
    Status: "PENDING",
    WallDate: "2026-12-15",
    WallTime: "09:00",
    ...overrides,
  });
  const { client, inputs } = sequenceClient(
    {
      Items: [item({}), item({ Status: "CANCELLED", WallTime: "09:30" })],
      LastEvaluatedKey: { GSI1PK: `CLINIC#${CLINIC}` },
    },
    {
      Items: [
        item({ DoctorUserId: "01M6MSQWFCK15Q3X04AQEQ0SD9", WallTime: "10:00" }),
        item({ ItemType: "OTHER", WallTime: "10:30" }),
        item({ Status: "COMPLETED", WallTime: "11:00" }),
      ],
    },
  );

  const taken = await new AppointmentRepository(
    client,
    "MainTable",
  ).findBlockingWallTimes(CLINIC, DOCTOR, from, to);

  assert.deepEqual(taken, [
    { date: "2026-12-15", time: "09:00" },
    { date: "2026-12-15", time: "11:00" },
  ]);
  const [first, second] = inputs as QueryCommandInput[];
  assert.equal(first.IndexName, "GSI1");
  assert.deepEqual(first.ExpressionAttributeValues, {
    ":clinic": `CLINIC#${CLINIC}`,
    ":from": "APPOINTMENT#2026-12-15T05:00:00.000Z",
    ":to": "APPOINTMENT#2026-12-16T05:00:00.000Z",
  });
  assert.ok(second.ExclusiveStartKey);
});

test("de las memberships directas de la sede sólo cuentan las DOCTOR: un ADMIN o un USER directo no recibe reservas", async () => {
  const membership = (UserId: string, Role: string) => ({
    ItemType: "MEMBERSHIP",
    UserId,
    Role,
    Specialties: ["Pediatría"],
  });
  const { client } = sequenceClient({
    Items: [
      membership(DOCTOR, "DOCTOR"),
      membership("01M6MSQWFCK15Q3X04AQEQ0SD8", "ADMIN"),
      membership("01M6MSQWFCK15Q3X04AQEQ0SD9", "USER"),
    ],
  });

  const doctors = await new DynamoDBBookingDirectory(
    client,
    "MainTable",
  ).findDoctorMemberships(CLINIC);

  assert.deepEqual(doctors, [{ userId: DOCTOR, specialties: ["Pediatría"] }]);
});

test("el portal lee del usuario sólo su nombre y su tratamiento, nunca su correo ni su teléfono", async () => {
  const { client, inputs } = capturingClient({ response: {} });

  await new DynamoDBBookingDirectory(client, "MainTable").findDoctorName(
    DOCTOR,
  );

  const [get] = inputs as GetCommandInput[];
  assert.deepEqual(Object.values(get.ExpressionAttributeNames ?? {}).sort(), [
    "FamilyName",
    "GivenName",
    "ItemType",
    "Treatment",
  ]);
});

const VISITOR = visitorIdSchema.parse("visitante-0001-abcdef");

const recordMissed = (client: ReturnType<typeof capturingClient>["client"]) =>
  new DynamoDBMissedBookings(client, "MainTable").record({
    accountId: ACCOUNT,
    clinicId: CLINIC,
    // 23:30 del 31 de diciembre en Lima: en UTC ya es enero.
    at: new Date("2027-01-01T04:30:00.000Z"),
    visitorId: VISITOR,
  });

test("la reserva perdida se guarda en la cuenta y el mes de Lima de la visita; la marca del visitante se borra a los dos días", async () => {
  const { client, inputs } = capturingClient();

  const outcome = await recordMissed(client);

  const [transaction] = inputs as TransactWriteCommandInput[];
  const [visitor, missed] = (transaction.TransactItems ?? []).map(
    (item) => item.Put,
  );
  assert.equal(outcome, "recorded");
  for (const put of [visitor, missed]) {
    assert.equal(put?.Item?.PK, `MISSED_BOOKINGS#${ACCOUNT}#2026-12`);
    assert.equal(put?.ConditionExpression, "attribute_not_exists(PK)");
  }
  const visitedAt = Math.floor(Date.parse("2027-01-01T04:30:00.000Z") / 1000);
  const DAY = 24 * 60 * 60;
  // La reserva perdida se borra sola a los 32 días; la marca del visitante, a
  // los dos días.
  assert.equal(missed?.Item?.DeleteAfter, visitedAt + 32 * DAY);
  assert.equal(visitor?.Item?.DeleteAfter, visitedAt + 2 * DAY);
  assert.equal(visitor?.Item?.SK, `${CLINIC}#v#2026-12-31#${VISITOR}`);
  assert.equal(visitor?.Item?.ItemType, "MISSED_BOOKING_VISITOR");
  assert.match(
    String(missed?.Item?.SK),
    new RegExp(`^${CLINIC}#n#2026-12-31#[0-9A-HJKMNP-TV-Z]{26}$`),
  );
  assert.equal(missed?.Item?.ItemType, "MISSED_BOOKING");
});

test("si el visitante ya se contó ese día, o lo está contando otro pedido suyo, no se registra; otro fallo de DynamoDB se propaga", async () => {
  const canceledWith = (codes: string[]) =>
    capturingClient({
      failure: new TransactionCanceledException({
        message: "Transaction cancelled",
        $metadata: {},
        CancellationReasons: codes.map((Code) => ({ Code })),
      }),
    }).client;

  assert.equal(
    await recordMissed(canceledWith(["ConditionalCheckFailed", "None"])),
    "already-counted",
  );
  assert.equal(
    await recordMissed(canceledWith(["TransactionConflict", "None"])),
    "already-counted",
  );
  // Otro motivo es un fallo de DynamoDB y no se oculta.
  await assert.rejects(
    recordMissed(canceledWith(["None", "ThrottlingError"])),
    TransactionCanceledException,
  );
});

test("las reservas perdidas de una sede en un día se cuentan en su mes, con lectura consistente", async () => {
  const { client, inputs } = capturingClient({ response: { Count: 7 } });

  const count = await new DynamoDBMissedBookings(
    client,
    "MainTable",
  ).countForClinicOn(ACCOUNT, CLINIC, new Date("2026-12-14T15:10:00.000Z"));

  const [query] = inputs as QueryCommandInput[];
  assert.equal(count, 7);
  assert.equal(query.Select, "COUNT");
  assert.equal(query.ConsistentRead, true);
  assert.deepEqual(query.ExpressionAttributeValues, {
    ":month": `MISSED_BOOKINGS#${ACCOUNT}#2026-12`,
    ":day": `${CLINIC}#n#2026-12-14#`,
  });
});

test("las reservas del mes de la cuenta se leen del ítem que suma la transacción, con lectura consistente", async () => {
  const { client, inputs } = capturingClient({
    response: { Item: { ItemType: "ACCOUNT_BOOKINGS", Count: 8 } },
  });

  const count = await new AppointmentRepository(
    client,
    "MainTable",
  ).countBookings(ACCOUNT, "2026-12");

  const [get] = inputs as GetCommandInput[];
  assert.equal(count, 8);
  assert.deepEqual(get.Key, { PK: `BOOKINGS#${ACCOUNT}#2026-12`, SK: "!" });
  assert.equal(get.ConsistentRead, true);
});

test("el uso del mes trae las reservas y los topes ya avisados, con lectura consistente; sin ítem, el mes está vacío", async () => {
  const { client, inputs } = capturingClient({
    response: {
      Item: {
        ItemType: "ACCOUNT_BOOKINGS",
        Count: 9,
        WarningSentForCaps: new Set([10]),
      },
    },
  });
  const repository = new AppointmentRepository(client, "MainTable");

  const usage = await repository.findMonthUsage(ACCOUNT, "2026-12");

  const [get] = inputs as GetCommandInput[];
  assert.deepEqual(usage, {
    count: 9,
    warningSentForCaps: [10],
    capReachedSentForCaps: [],
  });
  assert.deepEqual(get.Key, { PK: `BOOKINGS#${ACCOUNT}#2026-12`, SK: "!" });
  assert.equal(get.ConsistentRead, true);

  const empty = await new AppointmentRepository(
    capturingClient().client,
    "MainTable",
  ).findMonthUsage(ACCOUNT, "2027-01");
  assert.deepEqual(empty, {
    count: 0,
    warningSentForCaps: [],
    capReachedSentForCaps: [],
  });
});

test("marcar un aviso suma su tope al conjunto del mes sólo si no estaba; si ya estaba, no marca", async () => {
  const { client, inputs } = capturingClient();

  const marked = await new AppointmentRepository(
    client,
    "MainTable",
  ).markCapNoticeSent(ACCOUNT, "2026-12", "reached", 10);

  const [update] = inputs as UpdateCommandInput[];
  assert.equal(marked, true);
  assert.deepEqual(update.Key, { PK: `BOOKINGS#${ACCOUNT}#2026-12`, SK: "!" });
  assert.equal(update.UpdateExpression, "ADD #Sent :caps");
  assert.deepEqual(update.ExpressionAttributeNames, {
    "#Sent": "CapReachedSentForCaps",
  });
  assert.deepEqual(update.ExpressionAttributeValues, {
    ":caps": new Set([10]),
    ":cap": 10,
  });
  assert.match(update.ConditionExpression ?? "", /NOT contains\(#Sent, :cap\)/);

  const taken = await new AppointmentRepository(
    capturingClient({
      failure: new ConditionalCheckFailedException({
        message: "The conditional request failed",
        $metadata: {},
      }),
    }).client,
    "MainTable",
  ).markCapNoticeSent(ACCOUNT, "2026-12", "warning", 10);
  assert.equal(taken, false);
});

test("las reservas perdidas de la cuenta en el mes se cuentan en toda su partición, sin las marcas de los visitantes, sumando las páginas", async () => {
  const { client, inputs } = sequenceClient(
    { Count: 3, LastEvaluatedKey: { PK: "x", SK: "y" } },
    { Count: 2 },
  );

  const count = await new DynamoDBMissedBookings(
    client,
    "MainTable",
  ).countForAccountIn(ACCOUNT, "2026-12");

  const [first, second] = inputs as QueryCommandInput[];
  assert.equal(count, 5);
  assert.equal(first.KeyConditionExpression, "#PK = :month");
  assert.equal(first.FilterExpression, "#ItemType = :itemType");
  assert.deepEqual(first.ExpressionAttributeValues, {
    ":month": `MISSED_BOOKINGS#${ACCOUNT}#2026-12`,
    ":itemType": "MISSED_BOOKING",
  });
  assert.equal(first.Select, "COUNT");
  assert.equal(first.ConsistentRead, true);
  assert.deepEqual(second.ExclusiveStartKey, { PK: "x", SK: "y" });
});

test("las citas del día salen del índice de la sede en [desde, hasta), sumando las páginas y sólo con ítems de cita", async () => {
  const from = new Date("2026-12-15T05:00:00.000Z");
  const to = new Date("2026-12-16T05:00:00.000Z");
  const item = fromAppointmentToDynamo(appointment);
  const { client, inputs } = sequenceClient(
    { Items: [item], LastEvaluatedKey: { GSI1PK: `CLINIC#${CLINIC}` } },
    { Items: [{ ...item, ItemType: "OTHER" }] },
  );

  const found = await new DynamoDBClinicDay(
    client,
    "MainTable",
  ).findAppointments(CLINIC, from, to);

  assert.deepEqual(found, [
    {
      id: appointment.id,
      doctorUserId: DOCTOR,
      patientId: newPatient.id,
      specialty: "Pediatría",
      wallTime: "09:00",
      scheduledAt: appointment.scheduledAt,
      durationMinutes: 30,
      status: "PENDING",
    },
  ]);
  const [first, second] = inputs as QueryCommandInput[];
  assert.equal(first.IndexName, "GSI1");
  assert.equal(
    first.KeyConditionExpression,
    "#GSI1PK = :clinic AND #GSI1SK BETWEEN :from AND :to",
  );
  assert.deepEqual(first.ExpressionAttributeValues, {
    ":clinic": `CLINIC#${CLINIC}`,
    ":from": "APPOINTMENT#2026-12-15T05:00:00.000Z",
    ":to": "APPOINTMENT#2026-12-16T05:00:00.000Z",
  });
  assert.ok(second.ExclusiveStartKey);
  // Una cita que empieza justo en `to` ordena después del límite: queda fuera.
  const startingAtTo = fromAppointmentToDynamo({
    ...appointment,
    scheduledAt: to,
  });
  assert.ok(
    startingAtTo.GSI1SK > String(first.ExpressionAttributeValues?.[":to"]),
  );
});

test("de la ficha, la lista de hoy lee sólo el nombre, el apellido y el teléfono", async () => {
  const { client, inputs } = capturingClient({
    response: {
      Item: {
        ItemType: "PATIENT",
        Name: "Lucía",
        LastName: "Torres",
        Phone: "+51987654321",
      },
    },
  });

  const patient = await new DynamoDBClinicDay(client, "MainTable").findPatient(
    newPatient.id,
  );

  const [get] = inputs as GetCommandInput[];
  assert.deepEqual(get.Key, { PK: `PATIENT#${newPatient.id}`, SK: "!" });
  assert.deepEqual(Object.values(get.ExpressionAttributeNames ?? {}).sort(), [
    "ItemType",
    "LastName",
    "Name",
    "Phone",
  ]);
  assert.deepEqual(patient, {
    name: "Lucía",
    lastName: "Torres",
    phone: "+51987654321",
  });
});

test("los miembros de la sede se cuentan en el índice, sólo los ítems de membership, sumando las páginas", async () => {
  const { client, inputs } = sequenceClient(
    {
      Items: [{ ItemType: "MEMBERSHIP" }, { ItemType: "MEMBERSHIP" }],
      LastEvaluatedKey: { GSI1PK: `CLINIC#${CLINIC}` },
    },
    { Items: [{ ItemType: "MEMBERSHIP" }, { ItemType: "OTHER" }] },
  );

  const count = await new DynamoDBClinicDay(client, "MainTable").countMembers(
    CLINIC,
  );

  assert.equal(count, 3);
  const [first] = inputs as QueryCommandInput[];
  assert.deepEqual(first.ExpressionAttributeValues, {
    ":clinic": `CLINIC#${CLINIC}`,
    ":prefix": "MEMBER#",
  });
});

test("la cita del link se lee por su id, con lectura consistente, y sólo si el ítem es una cita", async () => {
  const item = fromAppointmentToDynamo(appointment);
  const { client, inputs } = capturingClient({ response: { Item: item } });
  const repository = new AppointmentRepository(client, "MainTable");

  const found = await repository.findById(appointment.id);

  const [get] = inputs as GetCommandInput[];
  assert.deepEqual(get.Key, { PK: `APPOINTMENT#${appointment.id}`, SK: "!" });
  assert.equal(get.ConsistentRead, true);
  assert.deepEqual(found, appointment);

  const other = capturingClient({
    response: { Item: { ...item, ItemType: "PATIENT" } },
  });
  assert.equal(
    await new AppointmentRepository(other.client, "MainTable").findById(
      appointment.id,
    ),
    undefined,
  );
});

test("la cita guarda el hash del link sólo si lo tiene, y una cita de antes sin RescheduleCount vale 0", async () => {
  const withHash = { ...appointment, accessSecretHash: "a".repeat(64) };
  const { items } = await transactionOf(booking({ appointment: withHash }));
  const put = items.at(-1)?.Put?.Item ?? {};
  assert.equal(put.AccessSecretHash, "a".repeat(64));
  assert.equal(put.RescheduleCount, 0);

  const plain = fromAppointmentToDynamo(appointment);
  assert.equal("AccessSecretHash" in plain, false);

  const { RescheduleCount: _count, ...older } = plain;
  assert.equal(fromDynamoToAppointment(older).rescheduleCount, 0);
});

test("cancelar cambia la cita a cancelada sólo si sigue activa y a la misma hora, y libera sólo su horario, en una transacción", async () => {
  const { client, inputs } = capturingClient();
  const cancelledAt = new Date("2026-12-10T15:00:00.000Z");

  const result = await new AppointmentRepository(client, "MainTable").cancel({
    appointment,
    reason: "CANNOT_MAKE_IT",
    cancelledAt,
  });

  assert.equal(result, "cancelled");
  const [transaction] = inputs as TransactWriteCommandInput[];
  const [update, release] = transaction.TransactItems ?? [];
  assert.deepEqual(update.Update?.Key, {
    PK: `APPOINTMENT#${appointment.id}`,
    SK: "!",
  });
  assert.match(
    update.Update?.ConditionExpression ?? "",
    /IN \(:pending, :confirmed\)/,
  );
  assert.match(
    update.Update?.ConditionExpression ?? "",
    /ClinicId = :clinicId AND DoctorUserId = :doctorUserId AND WallDate = :date AND WallTime = :time/,
  );
  assert.deepEqual(
    {
      cancelled: update.Update?.ExpressionAttributeValues?.[":cancelled"],
      cancelledAt: update.Update?.ExpressionAttributeValues?.[":cancelledAt"],
      reason: update.Update?.ExpressionAttributeValues?.[":reason"],
      clinicId: update.Update?.ExpressionAttributeValues?.[":clinicId"],
      doctorUserId: update.Update?.ExpressionAttributeValues?.[":doctorUserId"],
      date: update.Update?.ExpressionAttributeValues?.[":date"],
      time: update.Update?.ExpressionAttributeValues?.[":time"],
    },
    {
      cancelled: "CANCELLED",
      cancelledAt: cancelledAt.toISOString(),
      reason: "CANNOT_MAKE_IT",
      clinicId: CLINIC,
      doctorUserId: DOCTOR,
      date: "2026-12-15",
      time: "09:00",
    },
  );
  assert.match(
    update.Update?.ConditionExpression ?? "",
    /ItemType = :itemType/,
  );
  assert.match(
    release.Delete?.ConditionExpression ?? "",
    /AppointmentId = :appointmentId/,
  );
  assert.deepEqual(release.Delete?.Key, {
    PK: `SLOT#${CLINIC}#${DOCTOR}#2026-12-15T09:00`,
    SK: "!",
  });
  assert.equal(
    release.Delete?.ExpressionAttributeValues?.[":appointmentId"],
    appointment.id,
  );
});

test("si la cita cambió, cancelar no la toca y dice que cambió; otro error sube", async () => {
  const changed = capturingClient({
    failure: canceled(["ConditionalCheckFailed", "None"]),
  });
  assert.equal(
    await new AppointmentRepository(changed.client, "MainTable").cancel({
      appointment,
      reason: "CANNOT_MAKE_IT",
      cancelledAt: NOW,
    }),
    "changed",
  );

  const concurrent = capturingClient({
    failure: canceled(["TransactionConflict", "None"]),
  });
  assert.equal(
    await new AppointmentRepository(concurrent.client, "MainTable").cancel({
      appointment,
      reason: "CANNOT_MAKE_IT",
      cancelledAt: NOW,
    }),
    "changed",
  );

  const throttled = capturingClient({
    failure: canceled(["ThrottlingError", "None"]),
  });
  await assert.rejects(
    new AppointmentRepository(throttled.client, "MainTable").cancel({
      appointment,
      reason: "CANNOT_MAKE_IT",
      cancelledAt: NOW,
    }),
  );

  const broken = capturingClient({ failure: new Error("DynamoDB caído") });
  await assert.rejects(
    new AppointmentRepository(broken.client, "MainTable").cancel({
      appointment,
      reason: "CANNOT_MAKE_IT",
      cancelledAt: NOW,
    }),
    /DynamoDB caído/,
  );
});

test("la cita guarda el correo de la reserva sólo si tiene link, y lo lee de vuelta", async () => {
  const withLink = {
    ...appointment,
    accessSecretHash: "a".repeat(64),
    contactEmail: "lucia@example.com",
  };
  const item = fromAppointmentToDynamo(withLink);
  assert.equal(item.ContactEmail, "lucia@example.com");
  assert.equal(fromDynamoToAppointment(item).contactEmail, "lucia@example.com");
  assert.equal("ContactEmail" in fromAppointmentToDynamo(appointment), false);
});

test("reprogramar mueve la cita sólo si sigue activa, a la misma hora y sin reprogramar, libera su horario y toma el nuevo, en una transacción", async () => {
  const { client, inputs } = capturingClient();
  const wall = { date: "2026-12-16", time: "10:30" };

  const result = await new AppointmentRepository(
    client,
    "MainTable",
  ).reschedule({
    appointment,
    wall,
  });

  assert.equal(result, "rescheduled");
  const [transaction] = inputs as TransactWriteCommandInput[];
  const [update, release, take] = transaction.TransactItems ?? [];
  assert.deepEqual(update.Update?.Key, {
    PK: `APPOINTMENT#${appointment.id}`,
    SK: "!",
  });
  const condition = update.Update?.ConditionExpression ?? "";
  assert.match(condition, /ItemType = :itemType/);
  assert.match(condition, /#Status IN \(:pending, :confirmed\)/);
  assert.match(
    condition,
    /ClinicId = :clinicId AND DoctorUserId = :doctorUserId AND WallDate = :date AND WallTime = :time/,
  );
  assert.match(condition, /RescheduleCount < :max/);
  const values = update.Update?.ExpressionAttributeValues ?? {};
  assert.deepEqual(
    {
      newDate: values[":newDate"],
      newTime: values[":newTime"],
      scheduledAt: values[":scheduledAt"],
      gsiSk: values[":gsiSk"],
      date: values[":date"],
      time: values[":time"],
      max: values[":max"],
    },
    {
      newDate: "2026-12-16",
      newTime: "10:30",
      scheduledAt: "2026-12-16T15:30:00.000Z",
      gsiSk: `APPOINTMENT#2026-12-16T15:30:00.000Z#${appointment.id}`,
      date: "2026-12-15",
      time: "09:00",
      max: 1,
    },
  );
  assert.match(
    update.Update?.UpdateExpression ?? "",
    /GSI1SK = :gsiSk, GSI2SK = :gsiSk/,
  );
  assert.deepEqual(release.Delete?.Key, {
    PK: `SLOT#${CLINIC}#${DOCTOR}#2026-12-15T09:00`,
    SK: "!",
  });
  assert.match(
    release.Delete?.ConditionExpression ?? "",
    /AppointmentId = :appointmentId/,
  );
  assert.equal(take.Put?.Item?.PK, `SLOT#${CLINIC}#${DOCTOR}#2026-12-16T10:30`);
  assert.equal(take.Put?.Item?.AppointmentId, appointment.id);
  assert.equal(take.Put?.ConditionExpression, "attribute_not_exists(PK)");
});

test("si el horario nuevo ya está tomado, reprogramar lo dice; si la cita cambió, también; otro error sube", async () => {
  const outcomeOf = async (failure: Error) =>
    new AppointmentRepository(
      capturingClient({ failure }).client,
      "MainTable",
    ).reschedule({ appointment, wall: { date: "2026-12-16", time: "10:30" } });

  assert.equal(
    await outcomeOf(canceled(["None", "None", "ConditionalCheckFailed"])),
    "slot-taken",
  );
  assert.equal(
    await outcomeOf(canceled(["None", "None", "TransactionConflict"])),
    "slot-taken",
  );
  assert.equal(
    await outcomeOf(canceled(["ConditionalCheckFailed", "None", "None"])),
    "changed",
  );
  // Cancelada en otra pestaña y el horario tomado: primero que cambió.
  assert.equal(
    await outcomeOf(
      canceled(["ConditionalCheckFailed", "None", "ConditionalCheckFailed"]),
    ),
    "changed",
  );
  assert.equal(
    await outcomeOf(canceled(["TransactionConflict", "None", "None"])),
    "changed",
  );
  await assert.rejects(
    outcomeOf(canceled(["ThrottlingError", "None", "None"])),
  );
});
