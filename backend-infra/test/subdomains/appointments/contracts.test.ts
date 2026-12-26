import assert from "node:assert/strict";
import { test } from "node:test";
import type {
  GetCommandInput,
  QueryCommandInput,
  UpdateCommandInput,
} from "@aws-sdk/lib-dynamodb";
import { createSubscription } from "../../../src/subdomains/accounts/domain/subscription.entity";
import { fromSubscriptionToDynamo } from "../../../src/subdomains/accounts/infrastructure/persistence/dynamodb/subscription.mappers";
import { GetBookingStatusUseCase } from "../../../src/subdomains/appointments/application/get-booking-status.usecase";
import { DynamoDBAccountPlans } from "../../../src/subdomains/appointments/infrastructure/persistence/dynamodb/account-plans";
import { DynamoDBOwnerContacts } from "../../../src/subdomains/appointments/infrastructure/persistence/dynamodb/owner-contacts";
import { DoctorSpecialtiesRepository } from "../../../src/subdomains/organizations/infrastructure/persistence/dynamodb/doctor-specialties.repository";
import { ClinicPhonesRepository } from "../../../src/subdomains/organizations/infrastructure/persistence/dynamodb/clinic-phones.repository";
import { DynamoDBBookingDirectory } from "../../../src/subdomains/appointments/infrastructure/persistence/dynamodb/booking-directory";
import { DynamoDBClinicDay } from "../../../src/subdomains/appointments/infrastructure/persistence/dynamodb/clinic-day";
import { weeklyScheduleSchema } from "../../../src/subdomains/doctors/domain/value-objects/weekly-schedule.vo";
import { fromScheduleToDynamo } from "../../../src/subdomains/doctors/infrastructure/persistence/dynamodb/schedule.mappers";
import { createOwnerOrganization } from "../../../src/subdomains/organizations/domain/organization.entity";
import {
  fromClinicToDynamo,
  fromMembershipToDynamo,
} from "../../../src/subdomains/organizations/infrastructure/persistence/dynamodb/organization.mappers";
import {
  familyNameSchema,
  givenNameSchema,
} from "../../../src/subdomains/users/domain/value-objects/person-name.vo";
import { phoneSchema } from "../../../src/subdomains/users/domain/value-objects/phone.vo";
import { treatmentSchema } from "../../../src/subdomains/users/domain/value-objects/treatment.vo";
import { UserProfileRepository } from "../../../src/subdomains/users/infrastructure/persistence/dynamodb/user-profile.repository";
import { fromAccountToDynamo } from "../../../src/subdomains/users/infrastructure/persistence/dynamodb/account.mappers";
import { fromDomainToDynamo } from "../../../src/subdomains/users/infrastructure/persistence/dynamodb/user.mappers";
import { DynamoDBOrganizationClinics } from "../../../src/subdomains/appointments/infrastructure/persistence/dynamodb/organization-clinics";
import { buildUser, capturingClient, sequenceClient } from "../../fakes";

// `appointments` lee, para el portal, ítems que escriben `organizations`,
// `doctors` y `users`, con su propio esquema. Ninguno importa al otro: estas
// pruebas son las que comprueban que lo escrito es lo leído.

const user = buildUser();
const { clinic, memberships } = createOwnerOrganization({
  ownerUserId: user.id,
  accountId: user.accountId,
  name: "Consultorio Ana",
  address: "Av. Arequipa 123",
  specialty: "Pediatría",
});
const scheduleItem = fromScheduleToDynamo({
  userId: user.id,
  clinicId: clinic.id,
  accountId: user.accountId,
  weeklySchedule: weeklyScheduleSchema.parse([
    { dayOfWeek: 1, startTime: "09:00", endTime: "13:00" },
  ]),
  updatedAt: new Date("2026-12-09T15:00:00.000Z"),
});

const directoryWith = (response: object) => {
  const { client, inputs } = capturingClient({ response });
  return {
    directory: new DynamoDBBookingDirectory(client, "MainTable"),
    inputs,
  };
};

test("appointments lee la sede que escribe organizations", async () => {
  const item = fromClinicToDynamo(clinic);
  const { directory, inputs } = directoryWith({ Item: item });

  const found = await directory.findClinic(clinic.id);

  const [get] = inputs as GetCommandInput[];
  assert.deepEqual(get.Key, { PK: item.PK, SK: item.SK });
  assert.deepEqual(found, {
    id: clinic.id,
    name: "Consultorio Ana",
    address: "Av. Arequipa 123",
    accountId: user.accountId,
    organizationId: clinic.organizationId,
    patientContact: null,
  });
});

test("appointments lee, en el índice de la organización, las sedes que escribe organizations, sólo las de la cuenta", async () => {
  const item = fromClinicToDynamo(clinic);
  const otherAccount = { ...item, AccountId: "01M6MSQWFCK15Q3X04AQEQ0SZ9" };
  const { client, inputs } = capturingClient({
    response: { Items: [item, otherAccount] },
  });

  const ids = await new DynamoDBOrganizationClinics(
    client,
    "MainTable",
  ).findClinicIds(user.accountId, clinic.organizationId);

  const [query] = inputs as QueryCommandInput[];
  assert.equal(query.IndexName, "GSI1");
  assert.deepEqual(query.ExpressionAttributeValues, {
    ":organization": item.GSI1PK,
    ":clinic": "CLINIC#",
  });
  assert.ok(item.GSI1SK.startsWith("CLINIC#"));
  assert.deepEqual(ids, [clinic.id]);
});

test("appointments lee, en el índice de la sede, la membership DOCTOR que escribe organizations, con sus especialidades", async () => {
  const items = memberships.map(fromMembershipToDynamo);
  const doctorItem = items.find(({ Role }) => Role === "DOCTOR");
  assert.ok(doctorItem);
  const { client, inputs } = sequenceClient({ Items: items });

  const found = await new DynamoDBBookingDirectory(
    client,
    "MainTable",
  ).findDoctorMemberships(clinic.id);

  const [query] = inputs as QueryCommandInput[];
  assert.equal(query.IndexName, "GSI1");
  const values = query.ExpressionAttributeValues ?? {};
  assert.equal(doctorItem.GSI1PK, values[":clinic"]);
  assert.ok(doctorItem.GSI1SK.startsWith(String(values[":prefix"])));
  assert.deepEqual(found, [{ userId: user.id, specialties: ["Pediatría"] }]);
});

test("las métricas cuentan, en el índice de la sede, las memberships directas que escribe organizations", async () => {
  const clinicItems = memberships
    .map(fromMembershipToDynamo)
    .filter(({ GSI1PK }) => GSI1PK === `CLINIC#${clinic.id}`);
  // La membership ADMIN de la organización no está bajo la sede: quien sólo
  // hereda de la organización no cuenta.
  const organizationItem = memberships
    .map(fromMembershipToDynamo)
    .find(({ ResourceType }) => ResourceType === "ORGANIZATION");
  assert.ok(organizationItem);
  assert.notEqual(organizationItem.GSI1PK, `CLINIC#${clinic.id}`);
  assert.equal(clinicItems.length, memberships.length - 1);
  const { client, inputs } = sequenceClient({ Items: clinicItems });

  const count = await new DynamoDBClinicDay(client, "MainTable").countMembers(
    clinic.id,
  );

  const [query] = inputs as QueryCommandInput[];
  const values = query.ExpressionAttributeValues ?? {};
  for (const item of clinicItems) {
    assert.equal(item.GSI1PK, values[":clinic"]);
    assert.ok(item.GSI1SK.startsWith(String(values[":prefix"])));
  }
  assert.equal(count, clinicItems.length);
});

test("appointments lee, en el índice de la sede y por su clave, el horario que escribe doctors", async () => {
  const { client, inputs } = sequenceClient({ Items: [scheduleItem] });
  const scheduled = await new DynamoDBBookingDirectory(
    client,
    "MainTable",
  ).findScheduledUserIds(clinic.id);
  const [query] = inputs as QueryCommandInput[];
  const values = query.ExpressionAttributeValues ?? {};
  assert.equal(query.IndexName, "GSI1");
  assert.equal(scheduleItem.GSI1PK, values[":clinic"]);
  assert.ok(scheduleItem.GSI1SK.startsWith(String(values[":prefix"])));
  assert.deepEqual(scheduled, [user.id]);

  const { directory, inputs: gets } = directoryWith({ Item: scheduleItem });
  const schedule = await directory.findSchedule(clinic.id, user.id);
  const [get] = gets as GetCommandInput[];
  assert.deepEqual(get.Key, { PK: scheduleItem.PK, SK: scheduleItem.SK });
  assert.deepEqual(schedule, [
    { dayOfWeek: 1, startTime: "09:00", endTime: "13:00" },
  ]);
});

// El nombre no lo escribe el registro, sino «Tus datos» con un `UpdateItem`:
// se aplica ese `SET` sobre el ítem que crea el registro.
const withSet = (item: object, update: UpdateCommandInput) => {
  // Si «Tus datos» deja de ser un `SET` simple, esta imitación ya no sirve.
  assert.match(
    update.UpdateExpression ?? "",
    /^SET #\w+ = :\w+(, #\w+ = :\w+)*$/,
  );
  const names = update.ExpressionAttributeNames ?? {};
  const values = update.ExpressionAttributeValues ?? {};
  const assignments = (update.UpdateExpression ?? "")
    .replace(/^SET /, "")
    .split(",")
    .map((assignment) => assignment.split("=").map((part) => part.trim()));
  return {
    ...item,
    ...Object.fromEntries(
      assignments.map(([name, value]) => [names[name], values[value]]),
    ),
  };
};

const savedUserItem = async (treatment: "DR" | "DRA" | null) => {
  const saved = sequenceClient({});
  await new UserProfileRepository(saved.client, "MainTable").savePersonalData(
    user.id,
    {
      givenName: givenNameSchema.parse("Ana"),
      familyName: familyNameSchema.parse("Pérez"),
      phone: phoneSchema.parse("+51987654321"),
      treatment: treatmentSchema.nullable().parse(treatment),
    },
  );
  const [update] = saved.inputs as UpdateCommandInput[];
  const item = withSet(fromDomainToDynamo(user), update);
  assert.deepEqual(update.Key, { PK: item.PK, SK: item.SK });
  return item;
};

test("appointments lee el nombre y el tratamiento del médico que escribe users", async () => {
  for (const treatment of ["DRA", null] as const) {
    const item = await savedUserItem(treatment);
    const { directory, inputs } = directoryWith({ Item: item });

    const name = await directory.findDoctorName(user.id);

    const [get] = inputs as GetCommandInput[];
    assert.deepEqual(get.Key, { PK: item.PK, SK: item.SK });
    assert.deepEqual(name, {
      givenName: "Ana",
      familyName: "Pérez",
      treatment,
    });
  }
});

test("appointments lee por su clave la membership DOCTOR que escribe organizations", async () => {
  const doctorItem = memberships
    .map(fromMembershipToDynamo)
    .find(({ Role }) => Role === "DOCTOR");
  assert.ok(doctorItem);
  const { directory, inputs } = directoryWith({ Item: doctorItem });

  const found = await directory.findDoctorMembership(clinic.id, user.id);

  const [get] = inputs as GetCommandInput[];
  assert.deepEqual(get.Key, { PK: doctorItem.PK, SK: doctorItem.SK });
  assert.deepEqual(found, { userId: user.id, specialties: ["Pediatría"] });
});

test("appointments lee el plan de la suscripción que escribe accounts", async () => {
  const item = fromSubscriptionToDynamo(
    createSubscription({ accountId: user.accountId, plan: "CONSULTORIO" }),
  );
  const { client, inputs } = capturingClient({ response: { Item: item } });

  const plan = await new DynamoDBAccountPlans(client, "MainTable").findPlan(
    user.accountId,
  );

  const [get] = inputs as GetCommandInput[];
  assert.deepEqual(get.Key, { PK: item.PK, SK: item.SK });
  assert.equal(plan, "CONSULTORIO");
});

test("appointments lee el dueño de la cuenta y su correo y nombre, que escribe users", async () => {
  const account = fromAccountToDynamo({
    id: user.accountId,
    ownerUserId: user.id,
  });
  const owner = await savedUserItem(null);
  const { client, inputs } = sequenceClient({ Item: account }, { Item: owner });

  const found = await new DynamoDBOwnerContacts(client, "MainTable").findOwner(
    user.accountId,
  );

  const [getAccount, getUser] = inputs as GetCommandInput[];
  assert.deepEqual(getAccount.Key, { PK: account.PK, SK: account.SK });
  assert.deepEqual(getUser.Key, { PK: owner.PK, SK: owner.SK });
  assert.deepEqual(found, {
    email: user.email,
    givenName: "Ana",
    familyName: "Pérez",
  });
});

test("appointments lee el correo y el nombre del médico para avisarle de una cancelación, que escribe users", async () => {
  const doctor = await savedUserItem("DRA");
  const { client, inputs } = sequenceClient({ Item: doctor });

  const found = await new DynamoDBOwnerContacts(client, "MainTable").findUser(
    user.id,
  );

  const [get] = inputs as GetCommandInput[];
  assert.deepEqual(get.Key, { PK: doctor.PK, SK: doctor.SK });
  assert.deepEqual(found, {
    email: user.email,
    givenName: "Ana",
    familyName: "Pérez",
  });
});

test("el link de reservas muestra al médico con las especialidades que reemplaza organizations, por su clave y en el índice de la sede", async () => {
  const doctorItem = memberships
    .map(fromMembershipToDynamo)
    .find(({ Role }) => Role === "DOCTOR");
  assert.ok(doctorItem);
  const replaced = capturingClient();
  await new DoctorSpecialtiesRepository(replaced.client, "MainTable").replace(
    user.id,
    clinic.id,
    ["Dermatología", "Medicina general"],
  );
  const [update] = replaced.inputs as UpdateCommandInput[];
  assert.deepEqual(update.Key, { PK: doctorItem.PK, SK: doctorItem.SK });
  const updated = withSet(doctorItem, update);
  const expected = {
    userId: user.id,
    specialties: ["Dermatología", "Medicina general"],
  };

  const { directory } = directoryWith({ Item: updated });
  assert.deepEqual(
    await directory.findDoctorMembership(clinic.id, user.id),
    expected,
  );
  const listed = await new DynamoDBBookingDirectory(
    sequenceClient({ Items: [updated] }).client,
    "MainTable",
  ).findDoctorMemberships(clinic.id);
  assert.deepEqual(listed, [expected]);
});

// docs/spec/clinic-patient-contact: lo que guarda organizations es lo que leen
// el estado del link y el uso del mes.
const savedPhoneItem = async () => {
  const saving = capturingClient();
  await new ClinicPhonesRepository(saving.client, "MainTable").save(
    user.accountId,
    clinic.id,
    "+51987654321",
  );
  const [update] = saving.inputs as UpdateCommandInput[];
  const values = update.ExpressionAttributeValues ?? {};
  const attribute = String(update.ExpressionAttributeNames?.["#Phone"]);
  const item = { ...fromClinicToDynamo(clinic), [attribute]: values[":phone"] };
  assert.deepEqual(update.Key, { PK: item.PK, SK: item.SK });
  // La condición de la escritura se cumple sobre la sede que crea
  // organizations.
  assert.equal(item.ItemType, values[":itemType"]);
  assert.equal(item.AccountId, values[":accountId"]);
  return { item, attribute };
};

test("el directorio de la sede pide y lee el Phone que escribe organizations", async () => {
  const { item, attribute } = await savedPhoneItem();
  const { directory, inputs } = directoryWith({ Item: item });

  const found = await directory.findClinic(clinic.id);

  const [get] = inputs as GetCommandInput[];
  assert.ok(
    Object.values(get.ExpressionAttributeNames ?? {}).includes(attribute),
  );
  assert.equal(found?.patientContact, "+51987654321");
});

test("con el link cerrado por el tope, el estado del link trae el número guardado", async () => {
  const { item } = await savedPhoneItem();
  const { directory } = directoryWith({ Item: item });

  const status = await new GetBookingStatusUseCase(directory, {
    isClosed: async () => true,
  }).execute(clinic.id);

  assert.deepEqual(status, {
    kind: "found",
    isAcceptingBookings: false,
    patientContact: "+51987654321",
  });
});
