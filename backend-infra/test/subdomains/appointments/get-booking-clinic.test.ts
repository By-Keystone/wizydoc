import assert from "node:assert/strict";
import { test } from "node:test";
import { GetBookingClinicUseCase } from "../../../src/subdomains/appointments/application/get-booking-clinic.usecase";
import { handleGetBookingClinic } from "../../../src/subdomains/appointments/handlers/get-booking-clinic.http";
import {
  BOOKING_CLINIC_FAILED,
  CLINIC_NOT_FOUND,
} from "../../../src/subdomains/appointments/handlers/http-messages";
import { InMemoryBookingDirectory } from "../../fakes";

const SEDE = "01M6MSQWFCK15Q3X04AQEQ0SC1";
const OTRA_SEDE = "01M6MSQWFCK15Q3X04AQEQ0SC2";
const ANA = "01M6MSQWFCK15Q3X04AQEQ0SD1";
const BRUNO = "01M6MSQWFCK15Q3X04AQEQ0SD2";
const CARLA = "01M6MSQWFCK15Q3X04AQEQ0SD3";
const BLOCKS = [{ dayOfWeek: 1, startTime: "09:00", endTime: "13:00" }];

const portalFlow = () => {
  const directory = new InMemoryBookingDirectory();
  directory.clinics.set(SEDE, {
    id: SEDE,
    name: "Sede Miraflores",
    address: "Av. Larco 123",
    accountId: "01M6MSQWFCK15Q3X04AQEQ0SA1",
    organizationId: "01M6MSQWFCK15Q3X04AQEQ0SB1",
    patientContact: null,
  });
  directory.names.set(ANA, {
    givenName: "Ana",
    familyName: "Pérez",
    treatment: "DRA",
  });
  directory.names.set(BRUNO, {
    givenName: "Bruno",
    familyName: "Díaz",
    treatment: null,
  });
  directory.names.set(CARLA, {
    givenName: "Carla",
    familyName: "Ríos",
    treatment: "DRA",
  });
  return {
    directory,
    call: async (clinicId = SEDE) => {
      const response = await handleGetBookingClinic(
        {
          body: null,
          headers: {},
          pathParameters: { clinicId },
          queryStringParameters: null,
        },
        { getBookingClinic: new GetBookingClinicUseCase(directory) },
      );
      return { status: response.statusCode, body: JSON.parse(response.body) };
    },
  };
};

const attends = (
  flow: ReturnType<typeof portalFlow>,
  userId: string,
  specialties: string[],
  { schedule = true, clinicId = SEDE } = {},
) => {
  flow.directory.doctorMemberships.set(clinicId, [
    ...(flow.directory.doctorMemberships.get(clinicId) ?? []),
    { userId, specialties },
  ]);
  if (schedule) flow.directory.schedules.set(`${clinicId}#${userId}`, BLOCKS);
};

test("devuelve el nombre y la dirección de la sede", async () => {
  const { status, body } = await portalFlow().call();

  assert.equal(status, 200);
  assert.deepEqual(body.clinic, {
    id: SEDE,
    name: "Sede Miraflores",
    address: "Av. Larco 123",
  });
});

test("un médico con membership DOCTOR, especialidad y horario en la sede aparece con su nombre público y sus especialidades", async () => {
  const flow = portalFlow();
  attends(flow, ANA, ["Pediatría", "Medicina general"]);

  const { body } = await flow.call();

  assert.deepEqual(body.doctors, [
    {
      id: ANA,
      displayName: "Dra. Ana Pérez",
      specialties: ["Medicina general", "Pediatría"],
    },
  ]);
});

test("un médico sin especialidad, o sin horario en esa sede, no aparece", async () => {
  const flow = portalFlow();
  attends(flow, ANA, []);
  attends(flow, BRUNO, ["Pediatría"], { schedule: false });
  flow.directory.schedules.set(`${OTRA_SEDE}#${BRUNO}`, BLOCKS);

  const { body } = await flow.call();

  assert.deepEqual(body.doctors, []);
});

test("un administrador que no tiene membership DOCTOR en la sede no aparece", async () => {
  // Carla administra la organización: tiene horario guardado, pero ninguna
  // membership directa `DOCTOR` en la sede.
  const flow = portalFlow();
  attends(flow, ANA, ["Pediatría"]);
  flow.directory.schedules.set(`${SEDE}#${CARLA}`, BLOCKS);

  const { body } = await flow.call();

  assert.deepEqual(
    body.doctors.map(({ id }: { id: string }) => id),
    [ANA],
  );
});

test("sin tratamiento, el nombre público es sólo el nombre completo", async () => {
  const flow = portalFlow();
  attends(flow, BRUNO, ["Pediatría"]);
  attends(flow, ANA, ["Pediatría"]);

  const { body } = await flow.call();

  assert.deepEqual(
    body.doctors.map(({ displayName }: { displayName: string }) => displayName),
    ["Bruno Díaz", "Dra. Ana Pérez"],
  );
});

test("la respuesta no incluye el correo ni el teléfono del médico", async () => {
  const flow = portalFlow();
  attends(flow, ANA, ["Pediatría"]);

  const { body } = await flow.call();

  assert.deepEqual(Object.keys(body.doctors[0]).sort(), [
    "displayName",
    "id",
    "specialties",
  ]);
  assert.deepEqual(Object.keys(body).sort(), ["clinic", "doctors"]);
  assert.deepEqual(Object.keys(body.clinic).sort(), ["address", "id", "name"]);
});

test("una sede que no existe responde 404", async () => {
  const { status, body } = await portalFlow().call(OTRA_SEDE);

  assert.equal(status, 404);
  assert.deepEqual(body, { message: CLINIC_NOT_FOUND });
});

test("un id de sede que no es un ULID responde 400", async () => {
  const { status } = await portalFlow().call("no-es-un-ulid");

  assert.equal(status, 400);
});

test("si falla la lectura, responde 500 con su mensaje", async (context) => {
  context.mock.method(console, "error", () => {});
  const flow = portalFlow();
  flow.directory.failOnRead = true;

  const { status, body } = await flow.call();

  assert.equal(status, 500);
  assert.deepEqual(body, { message: BOOKING_CLINIC_FAILED });
});

test("un médico sin nombre guardado no aparece: no hay nombre público que mostrar", async () => {
  const flow = portalFlow();
  attends(flow, ANA, ["Pediatría"]);
  flow.directory.names.delete(ANA);

  const { body } = await flow.call();

  assert.deepEqual(body.doctors, []);
});
