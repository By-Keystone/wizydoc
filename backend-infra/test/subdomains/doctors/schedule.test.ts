import assert from "node:assert/strict";
import { test } from "node:test";
import { AuthorizeRequestUseCase } from "../../../src/authorization/application/authorize-request.usecase";
import type { Membership } from "../../../src/authorization/domain/membership.entity";
import { GetScheduleUseCase } from "../../../src/subdomains/doctors/application/get-schedule.usecase";
import { SaveScheduleUseCase } from "../../../src/subdomains/doctors/application/save-schedule.usecase";
import { handleGetSchedule } from "../../../src/subdomains/doctors/handlers/get-schedule.http";
import {
  NOT_DOCTOR_IN_CLINIC,
  SCHEDULE_FAILED,
} from "../../../src/subdomains/doctors/handlers/http-messages";
import { handleSaveSchedule } from "../../../src/subdomains/doctors/handlers/save-schedule.http";
import {
  buildUser,
  COGNITO_SUB,
  InMemoryClinicOrganizations,
  InMemorySchedules,
  InMemoryUsers,
  privateEvent,
  readDeclaredPolicy,
} from "../../fakes";

const savePolicy = readDeclaredPolicy("SaveScheduleFunction");
const getPolicy = readDeclaredPolicy("GetScheduleFunction");
const NOW = new Date("2026-11-30T15:00:00.000Z");
const ORGANIZATION_ID = "01M6MSQWFCK15Q3X04AQEQ0SB0";
const CLINIC_ID = "01M6MSQWFCK15Q3X04AQEQ0SC1";
const OTHER_CLINIC_ID = "01M6MSQWFCK15Q3X04AQEQ0SD2";

const mondayAndTuesday = [
  { dayOfWeek: 2, startTime: "09:00", endTime: "13:00" },
  { dayOfWeek: 1, startTime: "15:00", endTime: "19:00" },
  { dayOfWeek: 1, startTime: "09:00", endTime: "13:00" },
];
const sorted = [
  { dayOfWeek: 1, startTime: "09:00", endTime: "13:00" },
  { dayOfWeek: 1, startTime: "15:00", endTime: "19:00" },
  { dayOfWeek: 2, startTime: "09:00", endTime: "13:00" },
];

const user = buildUser();
const doctorAt = (clinicId = CLINIC_ID): Membership => ({
  resourceId: clinicId,
  resourceType: "CLINIC",
  accountId: user.accountId,
  role: "DOCTOR",
});
const organizationAdmin: Membership = {
  resourceId: ORGANIZATION_ID,
  resourceType: "ORGANIZATION",
  accountId: user.accountId,
  role: "ADMIN",
};

const scheduleFlow = (memberships: Membership[] = [doctorAt()]) => {
  const users = new InMemoryUsers([user]);
  users.incompleteOnboarding.add(user.id);
  users.memberships.set(user.id, memberships);
  const clinics = new InMemoryClinicOrganizations();
  clinics.organizationIds.set(CLINIC_ID, ORGANIZATION_ID);
  clinics.organizationIds.set(OTHER_CLINIC_ID, ORGANIZATION_ID);
  const schedules = new InMemorySchedules();
  const authorize = (policy = savePolicy) =>
    new AuthorizeRequestUseCase(users, clinics, policy);
  return {
    users,
    schedules,
    save: (
      body: unknown = { weeklySchedule: mondayAndTuesday },
      clinicId = CLINIC_ID,
    ) =>
      handleSaveSchedule(
        privateEvent({ resourceId: clinicId, body: JSON.stringify(body) }),
        {
          authorizeRequest: authorize(),
          saveSchedule: new SaveScheduleUseCase(schedules, () => NOW),
        },
      ),
    get: (clinicId = CLINIC_ID) =>
      handleGetSchedule(privateEvent({ resourceId: clinicId }), {
        authorizeRequest: authorize(getPolicy),
        getSchedule: new GetScheduleUseCase(schedules),
      }),
  };
};

const body = (response: { body: string }) => JSON.parse(response.body);

test("PUT del horario guarda el horario de quien atiende en la sede, ordenado por día y hora de inicio, y reemplaza el anterior", async () => {
  const { save, schedules } = scheduleFlow();

  const first = await save();
  const second = await save({
    weeklySchedule: [{ dayOfWeek: 3, startTime: "08:00", endTime: "12:00" }],
  });

  assert.equal(first.statusCode, 200);
  assert.deepEqual(body(first), { weeklySchedule: sorted });
  assert.equal(second.statusCode, 200);
  assert.deepEqual(
    [...schedules.schedules.values()],
    [
      {
        userId: user.id,
        clinicId: CLINIC_ID,
        accountId: user.accountId,
        weeklySchedule: [
          { dayOfWeek: 3, startTime: "08:00", endTime: "12:00" },
        ],
        updatedAt: NOW,
      },
    ],
  );
});

test("guardar el horario en una sede donde el usuario no atiende responde 403, aunque sea administrador de su organización", async () => {
  const { save, schedules } = scheduleFlow([doctorAt(), organizationAdmin]);

  const response = await save(undefined, OTHER_CLINIC_ID);

  assert.equal(response.statusCode, 403);
  assert.deepEqual(body(response), { message: NOT_DOCTOR_IN_CLINIC });
  assert.equal(schedules.schedules.size, 0);
});

test("guardar el horario en una sede de la que no es miembro, o que no existe, responde 404", async () => {
  const { save, schedules } = scheduleFlow([doctorAt()]);

  for (const clinicId of [
    OTHER_CLINIC_ID,
    "01M6MSQWFCK15Q3X04AQEQ0SZZ",
    "no-es-ulid",
  ]) {
    const response = await save(undefined, clinicId);

    assert.equal(response.statusCode, 404);
  }
  assert.equal(schedules.schedules.size, 0);
});

test("un horario con bloques que se solapan o con el inicio después del fin responde 400 y no guarda nada", async () => {
  const cases: [unknown[], string][] = [
    [
      [
        { dayOfWeek: 1, startTime: "09:00", endTime: "13:00" },
        { dayOfWeek: 1, startTime: "12:00", endTime: "15:00" },
      ],
      "Los rangos del lunes no pueden solaparse",
    ],
    [
      [{ dayOfWeek: 1, startTime: "13:00", endTime: "09:00" }],
      "La hora de inicio debe ser anterior a la hora de fin",
    ],
  ];
  for (const [weeklySchedule, message] of cases) {
    const { save, schedules } = scheduleFlow();

    const response = await save({ weeklySchedule });

    assert.equal(response.statusCode, 400);
    assert.deepEqual(body(response), { message });
    assert.equal(schedules.schedules.size, 0);
  }
});

test("un horario vacío, con más de 70 bloques, o un cuerpo que no es un objeto JSON responde 400", async () => {
  const block = { dayOfWeek: 1, startTime: "09:00", endTime: "09:10" };
  for (const invalid of [
    { weeklySchedule: [] },
    { weeklySchedule: Array.from({ length: 71 }, () => block) },
    ["no", "es", "objeto"],
    {},
  ]) {
    const response = await scheduleFlow().save(invalid);

    assert.equal(response.statusCode, 400);
  }
});

test("GET del horario responde el horario guardado, o null si no lo guardó", async () => {
  const flow = scheduleFlow();

  const before = await flow.get();
  await flow.save();
  const after = await flow.get();

  assert.equal(before.statusCode, 200);
  assert.deepEqual(body(before), { weeklySchedule: null });
  assert.equal(after.headers?.["cache-control"], "no-store");
  assert.deepEqual(body(after), { weeklySchedule: sorted });
});

test("ver el horario exige lo mismo que guardarlo: 403 si no atiende en la sede, 404 si no es miembro", async () => {
  const notDoctor = await scheduleFlow([doctorAt(), organizationAdmin]).get(
    OTHER_CLINIC_ID,
  );
  const notMember = await scheduleFlow([doctorAt()]).get(OTHER_CLINIC_ID);

  assert.equal(notDoctor.statusCode, 403);
  assert.equal(notMember.statusCode, 404);
});

test("las rutas del horario exigen ser miembro de la sede y no exigen el onboarding terminado", () => {
  const expected = {
    onboardingCompleted: false,
    member: true,
    resourceType: "CLINIC",
  };
  assert.deepEqual(savePolicy, expected);
  assert.deepEqual(getPolicy, expected);
});

test("si falla DynamoDB al guardar el horario o al leer la sesión, responde 500 con el mensaje de la ruta", async (context) => {
  context.mock.method(console, "error", () => {});
  const failingWrite = scheduleFlow();
  failingWrite.schedules.failOnWrite = true;
  const failingRead = scheduleFlow();
  failingRead.users.failOnRead = true;

  for (const flow of [failingWrite, failingRead]) {
    const response = await flow.save();

    assert.equal(response.statusCode, 500);
    assert.deepEqual(body(response), { message: SCHEDULE_FAILED });
  }
});

test("ni los datos personales ni los tokens aparecen en los logs", async (context) => {
  const errors = context.mock.method(console, "error", () => {});
  const flow = scheduleFlow();
  const secrets = ["ana@clinica.pe", COGNITO_SUB, "eyJhbGciOi.token.firma"];
  flow.schedules.save = async () => {
    throw new Error(`falló con ${secrets.join(" ")}`);
  };

  const response = await flow.save();

  const logged = JSON.stringify(
    errors.mock.calls.map((call) => call.arguments),
  );
  assert.equal(response.statusCode, 500);
  for (const secret of secrets) {
    assert.equal(logged.includes(secret), false, secret);
  }
});
