import assert from "node:assert/strict";
import { test } from "node:test";
import {
  AuthorizeRequestUseCase,
  routePolicySchema,
} from "../../../src/authorization/application/authorize-request.usecase";
import { ChangePasswordUseCase } from "../../../src/subdomains/users/application/change-password.usecase";
import type { EmailVO } from "../../../src/subdomains/users/domain/value-objects/email.vo";
import { handleChangePassword } from "../../../src/subdomains/users/handlers/change-password.http";
import {
  CHANGE_PASSWORD_FAILED,
  PASSWORD_CHANGED_WITHOUT_SIGN_OUT,
  TOO_MANY_ATTEMPTS,
} from "../../../src/subdomains/users/handlers/http-messages";
import {
  buildUser,
  COGNITO_SUB,
  InMemoryClinicOrganizations,
  InMemoryCognitoSessions,
  InMemoryUsers,
  privateEvent,
  readDeclaredPolicy,
} from "../../fakes";

const declaredPolicy = readDeclaredPolicy("ChangePasswordFunction");

const CURRENT = "contraseña-actual";
const NEW = "contraseña-nueva";

const passwordFlow = () => {
  const user = buildUser();
  const users = new InMemoryUsers([user]);
  const cognito = new InMemoryCognitoSessions();
  cognito.addAccount(user.email, CURRENT, COGNITO_SUB);
  const email = user.email as EmailVO;
  return {
    user,
    cognito,
    signInWith: (password: string) => cognito.signIn({ email, password }),
    call: (body: unknown) =>
      handleChangePassword(privateEvent({ body: JSON.stringify(body) }), {
        authorizeRequest: new AuthorizeRequestUseCase(
          users,
          new InMemoryClinicOrganizations(),
          declaredPolicy,
        ),
        changePassword: new ChangePasswordUseCase(cognito, cognito),
      }),
  };
};

const body = (response: { body: string }) => JSON.parse(response.body);

test("con la contraseña actual correcta y una nueva válida, guarda la nueva, cierra las sesiones anteriores y responde 200 con tokens nuevos", async () => {
  const { call, cognito } = passwordFlow();

  const response = await call({ currentPassword: CURRENT, newPassword: NEW });

  assert.equal(response.statusCode, 200);
  assert.equal(response.headers?.["cache-control"], "no-store");
  const session = body(response);
  assert.deepEqual(Object.keys(session).sort(), [
    "accessToken",
    "expiresIn",
    "idToken",
    "refreshToken",
  ]);
  assert.deepEqual(cognito.passwordChanges, [COGNITO_SUB]);
  assert.equal(
    cognito.revokedRefreshTokens.includes(session.refreshToken),
    false,
  );
});

test("después, iniciar sesión funciona con la nueva y no con la anterior", async () => {
  const { call, signInWith } = passwordFlow();

  await call({ currentPassword: CURRENT, newPassword: NEW });

  assert.equal((await signInWith(NEW)).kind, "accepted");
  assert.equal((await signInWith(CURRENT)).kind, "rejected");
  const secondChange = await call({
    currentPassword: CURRENT,
    newPassword: "otra-contraseña-nueva",
  });
  assert.equal(body(secondChange).code, "WRONG_CURRENT_PASSWORD");
});

test("un refresh token emitido antes del cambio ya no renueva la sesión", async () => {
  const { call, cognito, signInWith } = passwordFlow();
  const before = await signInWith(CURRENT);
  assert.equal(before.kind, "accepted");
  const oldRefreshToken =
    before.kind === "accepted" ? before.session.refreshToken : "";

  const response = await call({ currentPassword: CURRENT, newPassword: NEW });

  assert.equal(await cognito.refresh(oldRefreshToken), undefined);
  assert.notEqual(
    await cognito.refresh(body(response).refreshToken),
    undefined,
  );
});

test("con la contraseña actual incorrecta responde 400 con WRONG_CURRENT_PASSWORD y no cambia nada", async () => {
  const { call, cognito, signInWith } = passwordFlow();

  const response = await call({
    currentPassword: "otra-cosa",
    newPassword: NEW,
  });

  assert.equal(response.statusCode, 400);
  assert.deepEqual(body(response), {
    message: "La contraseña actual no es correcta.",
    code: "WRONG_CURRENT_PASSWORD",
  });
  assert.deepEqual(cognito.passwordChanges, []);
  assert.equal((await signInWith(CURRENT)).kind, "accepted");
});

test("una contraseña nueva que no cumple las reglas del registro responde 400 con su mensaje y no llama a Cognito", async () => {
  for (const newPassword of [
    "corta",
    " con-espacio-al-borde",
    "a".repeat(257),
  ]) {
    const { call, cognito } = passwordFlow();

    const response = await call({ currentPassword: CURRENT, newPassword });

    assert.equal(response.statusCode, 400, newPassword);
    assert.equal(typeof body(response).message, "string");
    assert.deepEqual(cognito.checkedSubs, []);
    assert.deepEqual(cognito.passwordChanges, []);
  }
});

test("sin contraseña actual responde 400 con «Escribe tu contraseña actual.»", async () => {
  for (const currentPassword of [undefined, ""]) {
    const { call, cognito } = passwordFlow();

    const response = await call({ currentPassword, newPassword: NEW });

    assert.equal(response.statusCode, 400);
    assert.equal(body(response).message, "Escribe tu contraseña actual.");
    assert.deepEqual(cognito.passwordChanges, []);
  }
});

test("con la cuenta bloqueada por Cognito responde 429 y no cambia nada", async () => {
  const { call, cognito, user } = passwordFlow();
  cognito.lockOut(user.email);

  const response = await call({ currentPassword: CURRENT, newPassword: NEW });

  assert.equal(response.statusCode, 429);
  assert.equal(body(response).message, TOO_MANY_ATTEMPTS);
  assert.deepEqual(cognito.passwordChanges, []);
});

test("si falla cerrar las otras sesiones después de guardar la nueva, responde 500 con el mensaje que dice que la contraseña sí cambió", async () => {
  const { call, cognito } = passwordFlow();
  cognito.failOnSignOutEverywhere = new Error("Cognito no disponible");

  const response = await call({ currentPassword: CURRENT, newPassword: NEW });

  assert.equal(response.statusCode, 500);
  assert.equal(body(response).message, PASSWORD_CHANGED_WITHOUT_SIGN_OUT);
  assert.deepEqual(cognito.passwordChanges, [COGNITO_SUB]);
});

test("si falla abrir la sesión nueva después de cerrar las otras, responde el mismo 500, con la contraseña cambiada y las sesiones anteriores cerradas", async () => {
  const { call, cognito, signInWith } = passwordFlow();
  const before = await signInWith(CURRENT);
  const oldRefreshToken =
    before.kind === "accepted" ? before.session.refreshToken : "";
  cognito.failOnStart = new Error("Cognito no disponible");

  const response = await call({ currentPassword: CURRENT, newPassword: NEW });

  assert.equal(response.statusCode, 500);
  assert.equal(body(response).message, PASSWORD_CHANGED_WITHOUT_SIGN_OUT);
  assert.deepEqual(cognito.passwordChanges, [COGNITO_SUB]);
  assert.equal(await cognito.refresh(oldRefreshToken), undefined);
});

test("si Cognito falla antes de guardar, responde 500 con «No pudimos cambiar tu contraseña.» y no cambia nada", async () => {
  const { call, cognito } = passwordFlow();
  cognito.checkPassword = async () => {
    throw new Error("Cognito no disponible");
  };

  const response = await call({ currentPassword: CURRENT, newPassword: NEW });

  assert.equal(response.statusCode, 500);
  assert.equal(body(response).message, CHANGE_PASSWORD_FAILED);
  assert.deepEqual(cognito.passwordChanges, []);
});

test("ninguna contraseña aparece en los logs", async () => {
  const logged: string[] = [];
  const original = {
    error: console.error,
    log: console.log,
    warn: console.warn,
  };
  for (const level of ["error", "log", "warn"] as const) {
    console[level] = (...args: unknown[]) => {
      logged.push(args.map((arg) => String(arg)).join(" "));
    };
  }
  try {
    for (const failure of ["antes", "después"]) {
      const { call, cognito } = passwordFlow();
      if (failure === "antes") {
        cognito.checkPassword = async () => {
          throw new Error(`falló con ${CURRENT}`);
        };
      } else {
        cognito.failOnSignOutEverywhere = new Error(`falló con ${NEW}`);
      }
      await call({ currentPassword: CURRENT, newPassword: NEW });
    }
    await passwordFlow().call({
      currentPassword: CURRENT,
      newPassword: "corta",
    });
  } finally {
    Object.assign(console, original);
  }

  for (const line of logged) {
    for (const password of [CURRENT, NEW, "corta"]) {
      assert.equal(line.includes(password), false, line);
    }
  }
});

test("la ruta exige sesión con el correo confirmado y el onboarding terminado", () => {
  const policy = routePolicySchema.parse(declaredPolicy);
  assert.equal(policy.confirmed, true);
  assert.equal(policy.onboardingCompleted, true);
  assert.equal(policy.member, undefined);
});
