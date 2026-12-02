import assert from "node:assert/strict";
import { test } from "node:test";
import { AuthorizeRequestUseCase } from "../../../src/authorization/application/authorize-request.usecase";
import { UpdateProfileUseCase } from "../../../src/subdomains/users/application/update-profile.usecase";
import { PERSONAL_DATA_FAILED } from "../../../src/subdomains/users/handlers/http-messages";
import { handleUpdateProfile } from "../../../src/subdomains/users/handlers/update-profile.http";
import {
  buildUser,
  COGNITO_SUB,
  InMemoryClinicOrganizations,
  InMemoryUserProfiles,
  InMemoryUsers,
  privateEvent,
  readDeclaredPolicy,
} from "../../fakes";

const declaredPolicy = readDeclaredPolicy("UpdateProfileFunction");

const validBody = {
  givenName: "  Ana ",
  familyName: "Pérez",
  phone: "987 654 321",
  treatment: "DRA",
};

const bodyEvent = (body: unknown) =>
  privateEvent({ body: JSON.stringify(body) });

const profileFlow = ({
  onboardingCompleted = false,
}: {
  onboardingCompleted?: boolean;
} = {}) => {
  const user = buildUser();
  const users = new InMemoryUsers([user]);
  if (!onboardingCompleted) users.incompleteOnboarding.add(user.id);
  const profiles = new InMemoryUserProfiles(users);
  return {
    user,
    users,
    profiles,
    call: (event = bodyEvent(validBody)) =>
      handleUpdateProfile(event, {
        authorizeRequest: new AuthorizeRequestUseCase(
          users,
          new InMemoryClinicOrganizations(),
          declaredPolicy,
        ),
        updateProfile: new UpdateProfileUseCase(profiles),
      }),
  };
};

const body = (response: { body: string }) => JSON.parse(response.body);

test("PUT /api/users/me guarda el nombre, el apellido, el celular con +51 y el tratamiento, antes y después de terminar el onboarding", async () => {
  for (const onboardingCompleted of [false, true]) {
    const { call, user } = profileFlow({ onboardingCompleted });

    const response = await call();

    assert.equal(response.statusCode, 200);
    assert.deepEqual(body(response), {
      givenName: "Ana",
      familyName: "Pérez",
      phone: "+51987654321",
      treatment: "DRA",
    });
    assert.equal(user.givenName, "Ana");
    assert.equal(user.familyName, "Pérez");
    assert.equal(user.phone, "+51987654321");
    assert.equal(user.treatment, "DRA");
  }
});

test("PUT /api/users/me guarda un celular de otro país de Sudamérica en formato internacional", async () => {
  const { call, user } = profileFlow();

  const response = await call(
    bodyEvent({ ...validBody, phone: "+57 300 123 4567" }),
  );

  assert.equal(response.statusCode, 200);
  assert.equal(user.phone, "+573001234567");
});

test("PUT /api/users/me sin tratamiento guarda null, y guardar otra vez reemplaza los datos", async () => {
  const { call, user } = profileFlow();
  await call();

  const response = await call(
    bodyEvent({ ...validBody, givenName: "Lucía", treatment: undefined }),
  );

  assert.equal(response.statusCode, 200);
  assert.equal(user.givenName, "Lucía");
  assert.equal(user.treatment, null);
});

// La spec del onboarding por subdominio decía «que no es de Perú»; desde
// phone-south-america, un número de fuera de Sudamérica (docs/spec/).
test("un celular de fuera de Sudamérica, o un nombre vacío, responde 400 y no guarda nada", async () => {
  const invalidBodies = [
    { ...validBody, phone: "+1 415 555 2671" },
    { ...validBody, phone: "" },
    { ...validBody, givenName: "   " },
    { ...validBody, familyName: "" },
  ];
  for (const invalidBody of invalidBodies) {
    const { call, user, profiles } = profileFlow();

    const response = await call(bodyEvent(invalidBody));

    assert.equal(response.statusCode, 400);
    assert.deepEqual(profiles.saved, []);
    assert.equal(user.givenName, undefined);
  }
});

test("el 400 lleva el mensaje del primer campo inválido", async () => {
  const cases: [Record<string, unknown>, string][] = [
    [{ givenName: "" }, "Escribe tu nombre."],
    [
      { givenName: "a".repeat(101) },
      "El nombre no puede tener más de 100 caracteres.",
    ],
    [{ familyName: "" }, "Escribe tu apellido."],
    [
      { familyName: "a".repeat(101) },
      "El apellido no puede tener más de 100 caracteres.",
    ],
    [{ phone: "" }, "Escribe tu celular."],
    [{ phone: "12345" }, "Revisa el número: no es válido para ese país."],
    [
      { phone: "+1 202 555 0100" },
      "Por ahora sólo aceptamos números de Sudamérica.",
    ],
    [{ treatment: "PROF" }, "Tratamiento inválido"],
  ];
  for (const [override, message] of cases) {
    const response = await profileFlow().call(
      bodyEvent({ ...validBody, ...override }),
    );

    assert.equal(response.statusCode, 400);
    assert.deepEqual(body(response), { message });
  }
});

test("un cuerpo que no es un objeto JSON responde 400 con «La solicitud no es válida.»", async () => {
  for (const event of [
    privateEvent({ body: null }),
    privateEvent({ body: "no es json" }),
    privateEvent({ body: JSON.stringify(["Ana"]) }),
  ]) {
    const response = await profileFlow().call(event);

    assert.equal(response.statusCode, 400);
    assert.deepEqual(body(response), { message: "La solicitud no es válida." });
  }
});

test("con el cuerpo inválido responde 400 sin leer la sesión", async () => {
  const flow = profileFlow();
  flow.users.failOnRead = true;

  const response = await flow.call(bodyEvent({ ...validBody, givenName: "" }));

  assert.equal(response.statusCode, 400);
});

test("el ROUTE_POLICY de UpdateProfileFunction no exige el onboarding terminado ni membership", () => {
  assert.deepEqual(declaredPolicy, { onboardingCompleted: false });
});

test("si falla DynamoDB al escribir o al leer la sesión, responde 500 con el mensaje de la ruta", async (context) => {
  context.mock.method(console, "error", () => {});
  const failingWrite = profileFlow();
  failingWrite.profiles.savePersonalData = async () => {
    throw new Error("ConditionalCheckFailedException");
  };
  const failingRead = profileFlow();
  failingRead.users.failOnRead = true;

  for (const flow of [failingWrite, failingRead]) {
    const response = await flow.call();

    assert.equal(response.statusCode, 500);
    assert.deepEqual(body(response), { message: PERSONAL_DATA_FAILED });
  }
});

test("ni los datos personales ni los tokens aparecen en los logs", async (context) => {
  const errors = context.mock.method(console, "error", () => {});
  const flow = profileFlow();
  const secrets = [
    "Ana",
    "Pérez",
    "987654321",
    "ana@clinica.pe",
    COGNITO_SUB,
    "eyJhbGciOi.token.firma",
  ];
  flow.profiles.savePersonalData = async () => {
    throw new Error(`falló con ${secrets.join(" ")}`);
  };

  const response = await flow.call();

  const logged = JSON.stringify(
    errors.mock.calls.map((call) => call.arguments),
  );
  assert.equal(response.statusCode, 500);
  for (const secret of secrets) {
    assert.equal(logged.includes(secret), false, secret);
    assert.equal(response.body.includes(secret), false, secret);
  }
});
