import assert from "node:assert/strict";
import { test } from "node:test";
import { ConditionalCheckFailedException } from "@aws-sdk/client-dynamodb";
import type { UpdateCommandInput } from "@aws-sdk/lib-dynamodb";
import { AuthorizeRequestUseCase } from "../../../src/authorization/application/authorize-request.usecase";
import type { Membership } from "../../../src/authorization/domain/membership.entity";
import { UpdateClinicPhoneUseCase } from "../../../src/subdomains/organizations/application/update-clinic-phone.usecase";
import { normalizeClinicPhone } from "../../../src/subdomains/organizations/domain/clinic-phone";
import type { IClinicPhones } from "../../../src/subdomains/organizations/domain/repository/clinic-phones.repository";
import { handleUpdateClinicPhone } from "../../../src/subdomains/organizations/handlers/update-clinic-phone.http";
import { ClinicPhonesRepository } from "../../../src/subdomains/organizations/infrastructure/persistence/dynamodb/clinic-phones.repository";
import {
  buildUser,
  capturingClient,
  InMemoryClinicOrganizations,
  InMemoryUsers,
  privateEvent,
  readDeclaredPolicy,
} from "../../fakes";

// Los criterios de docs/spec/clinic-patient-contact/spec.md.

const declaredPolicy = readDeclaredPolicy("UpdateClinicPhoneFunction");
const ORG = "01M6MSQWFCK15Q3X04AQEQ0SB0";
const SEDE = "01M6MSQWFCK15Q3X04AQEQ0SC1";
const OTRA_SEDE = "01M6MSQWFCK15Q3X04AQEQ0SC2";
const INVALID =
  "Escribe un celular de 9 dígitos que empiece con 9, o un fijo con su código de ciudad.";
const user = buildUser();

const membershipIn = (
  resourceId: string,
  role: Membership["role"],
  resourceType: Membership["resourceType"] = "CLINIC",
): Membership => ({
  resourceId,
  resourceType,
  accountId: user.accountId,
  role,
});

class InMemoryClinicPhones implements IClinicPhones {
  readonly phones = new Map<string, string | null>();
  readonly accounts: string[] = [];
  exists = true;

  async save(accountId: string, clinicId: string, phone: string | null) {
    if (!this.exists) return false;
    this.accounts.push(accountId);
    this.phones.set(clinicId, phone);
    return true;
  }
}

const phoneFlow = (memberships = [membershipIn(SEDE, "ADMIN")]) => {
  const users = new InMemoryUsers([user]);
  users.memberships.set(user.id, memberships);
  const organizations = new InMemoryClinicOrganizations();
  organizations.organizationIds.set(SEDE, ORG);
  organizations.organizationIds.set(OTRA_SEDE, ORG);
  const phones = new InMemoryClinicPhones();
  return {
    phones,
    save: async (body: unknown) => {
      const response = await handleUpdateClinicPhone(
        privateEvent({ resourceId: SEDE, body: JSON.stringify(body) }),
        {
          authorizeRequest: new AuthorizeRequestUseCase(
            users,
            organizations,
            declaredPolicy,
          ),
          updateClinicPhone: new UpdateClinicPhoneUseCase(phones),
        },
      );
      return { status: response.statusCode, body: JSON.parse(response.body) };
    },
  };
};

test("un ADMIN de la sede guarda un celular escrito con espacios y se guarda +51987654321", async () => {
  const flow = phoneFlow();

  const { status, body } = await flow.save({ patientContact: "987 654 321" });

  assert.equal(status, 200);
  assert.deepEqual(body, { patientContact: "+51987654321" });
  assert.equal(flow.phones.phones.get(SEDE), "+51987654321");
  // La escritura se acota a la cuenta de la sede que resolvió la policy.
  assert.deepEqual(flow.phones.accounts, [user.accountId]);
});

test("si la sede desaparece antes de guardar, responde 404 como el api de Railway", async () => {
  const flow = phoneFlow();
  flow.phones.exists = false;

  const { status, body } = await flow.save({ patientContact: "987654321" });

  assert.equal(status, 404);
  assert.deepEqual(body, { message: "No encontramos lo que buscas." });
});

test("se aceptan un fijo de Lima, uno de provincia y uno con el 0 de adelante, con y sin +51", () => {
  for (const [raw, expected] of [
    ["(01) 234-5678", "+5112345678"],
    ["12345678", "+5112345678"],
    ["+51 1 2345678", "+5112345678"],
    // Provincia: el código de ciudad de 2 dígitos y 6 más.
    ["044 123456", "+5144123456"],
    ["44 123456", "+5144123456"],
    ["+51 44 123456", "+5144123456"],
    ["044 1234567", null],
    ["51 987 654 321", "+51987654321"],
    ["+51987654321", "+51987654321"],
  ] as const) {
    assert.equal(normalizeClinicPhone(raw), expected, raw);
  }
});

test("un número de otro país, con letras o con otro largo responde 400 con su mensaje y no cambia nada", async () => {
  for (const patientContact of [
    "+54 9 11 2345 6789",
    "98765432a",
    "98765432",
    "9876543210",
    "887654321",
    7,
  ]) {
    const flow = phoneFlow();

    const { status, body } = await flow.save({ patientContact });

    assert.equal(status, 400, String(patientContact));
    assert.deepEqual(body, { message: INVALID });
    assert.equal(flow.phones.phones.size, 0);
  }
  const missing = phoneFlow();
  const withoutField = await missing.save({});
  assert.equal(withoutField.status, 400);
  assert.deepEqual(withoutField.body, { message: INVALID });
  assert.equal(missing.phones.phones.size, 0);
});

test("null o un texto vacío quitan el número", async () => {
  for (const patientContact of [null, "", "   "]) {
    const flow = phoneFlow();

    const { status, body } = await flow.save({ patientContact });

    assert.equal(status, 200);
    assert.deepEqual(body, { patientContact: null });
    assert.equal(flow.phones.phones.get(SEDE), null);
  }
});

test("el administrador de la organización también puede guardarlo", async () => {
  const flow = phoneFlow([membershipIn(ORG, "ADMIN", "ORGANIZATION")]);

  const { status } = await flow.save({ patientContact: "987654321" });

  assert.equal(status, 200);
  assert.equal(flow.phones.phones.get(SEDE), "+51987654321");
});

test("un DOCTOR de la sede recibe 403 y no cambia nada", async () => {
  const flow = phoneFlow([membershipIn(SEDE, "DOCTOR")]);

  const { status } = await flow.save({ patientContact: "987654321" });

  assert.equal(status, 403);
  assert.equal(flow.phones.phones.size, 0);
});

test("quien no es miembro de la sede recibe 404", async () => {
  const flow = phoneFlow([membershipIn(OTRA_SEDE, "ADMIN")]);

  const { status } = await flow.save({ patientContact: "987654321" });

  assert.equal(status, 404);
  assert.equal(flow.phones.phones.size, 0);
});

test("el número se guarda en el ítem de la sede, sólo si existe; sin número, el atributo se quita", async () => {
  const saving = capturingClient();
  assert.equal(
    await new ClinicPhonesRepository(saving.client, "MainTable").save(
      user.accountId,
      SEDE,
      "+51987654321",
    ),
    true,
  );
  const [set] = saving.inputs as UpdateCommandInput[];
  assert.deepEqual(set.Key, { PK: `CLINIC#${SEDE}`, SK: "!" });
  assert.equal(set.UpdateExpression, "SET #Phone = :phone");
  assert.equal(
    set.ConditionExpression,
    "#ItemType = :itemType AND #AccountId = :accountId",
  );
  assert.deepEqual(set.ExpressionAttributeValues, {
    ":itemType": "CLINIC",
    ":accountId": user.accountId,
    ":phone": "+51987654321",
  });

  const removing = capturingClient();
  await new ClinicPhonesRepository(removing.client, "MainTable").save(
    user.accountId,
    SEDE,
    null,
  );
  const [remove] = removing.inputs as UpdateCommandInput[];
  assert.equal(remove.UpdateExpression, "REMOVE #Phone");
  assert.deepEqual(remove.ExpressionAttributeValues, {
    ":itemType": "CLINIC",
    ":accountId": user.accountId,
  });

  const missing = capturingClient({
    failure: new ConditionalCheckFailedException({
      message: "no existe",
      $metadata: {},
    }),
  });
  assert.equal(
    await new ClinicPhonesRepository(missing.client, "MainTable").save(
      user.accountId,
      SEDE,
      null,
    ),
    false,
  );
});

test("la ruta exige ser ADMIN de la sede o de su organización", () => {
  assert.deepEqual(declaredPolicy, {
    member: true,
    resourceType: "CLINIC",
    roles: ["ADMIN"],
  });
});
