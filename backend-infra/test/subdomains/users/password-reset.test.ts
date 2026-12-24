import assert from "node:assert/strict";
import { test } from "node:test";
import { RequestPasswordResetUseCase } from "../../../src/subdomains/users/application/request-password-reset.usecase";
import { ResetPasswordUseCase } from "../../../src/subdomains/users/application/reset-password.usecase";
import type { IIpRateLimit } from "../../../src/subdomains/users/application/ports/ip-rate-limit.port";
import type { PasswordResetEmail } from "../../../src/subdomains/users/application/ports/password-reset-emails.port";
import type { PasswordReset } from "../../../src/subdomains/users/domain/password-reset.entity";
import type { IPasswordResetRepository } from "../../../src/subdomains/users/domain/repository/password-reset.repository";
import type { EmailVO } from "../../../src/subdomains/users/domain/value-objects/email.vo";
import { handleRequestPasswordReset } from "../../../src/subdomains/users/handlers/request-password-reset.http";
import { handleResetPassword } from "../../../src/subdomains/users/handlers/reset-password.http";
import {
  AllowingFirstAttempts,
  buildUser,
  COGNITO_SUB,
  CountingIpRateLimit,
  InMemoryCognitoSessions,
  InMemoryUsers,
} from "../../fakes";

// Los criterios de docs/spec/password-reset/spec.md.

const OLD = "contraseña-de-antes";
const NEW = "contraseña-nueva";
const IP = { "x-real-ip": "203.0.113.7" };
const user = buildUser();

const event = (body: unknown) => ({
  body: typeof body === "string" ? body : JSON.stringify(body),
  headers: IP,
});

class InMemoryPasswordResets implements IPasswordResetRepository {
  readonly byUser = new Map<string, PasswordReset>();

  async saveUnlessRequestedRecently(reset: PasswordReset) {
    const previous = this.byUser.get(reset.userId);
    if (
      previous &&
      reset.createdAt.getTime() - previous.createdAt.getTime() < 60_000
    ) {
      return false;
    }
    this.byUser.set(reset.userId, reset);
    return true;
  }

  async consume(userId: string, secretHash: string, now: Date) {
    const reset = this.byUser.get(userId);
    if (!reset || reset.secretHash !== secretHash || reset.expiresAt <= now) {
      return false;
    }
    this.byUser.delete(userId);
    return true;
  }
}

const resetFlow = () => {
  let now = new Date("2026-12-24T10:00:00.000Z");
  const users = new InMemoryUsers([user]);
  const cognito = new InMemoryCognitoSessions();
  cognito.addAccount(user.email, OLD, COGNITO_SUB);
  const resets = new InMemoryPasswordResets();
  const sent: PasswordResetEmail[] = [];
  const waits: number[] = [];
  const clock = () => now;
  let elapsed = 0;
  let elapsedPerCall = 0;
  return {
    cognito,
    resets,
    sent,
    waits,
    /** Cuánto tarda cada pedido, en milisegundos. */
    takes: (milliseconds: number) => {
      elapsed = 0;
      elapsedPerCall = milliseconds;
    },
    advance: (minutes: number) => {
      now = new Date(now.getTime() + minutes * 60_000);
    },
    lastToken: () => sent.at(-1)?.token ?? "",
    signInWith: (password: string) =>
      cognito.signIn({ email: user.email as EmailVO, password }),
    request: async (
      body: unknown,
      sendAttempts: IIpRateLimit = new CountingIpRateLimit(),
    ) => {
      const response = await handleRequestPasswordReset(event(body), {
        sendAttempts,
        requestPasswordReset: new RequestPasswordResetUseCase(
          users,
          resets,
          {
            sendPasswordReset: async (email) => {
              sent.push(email);
            },
          },
          clock,
        ),
        wait: async (milliseconds) => {
          waits.push(milliseconds);
        },
        nowInMilliseconds: () => {
          const current = elapsed;
          elapsed += elapsedPerCall;
          return current;
        },
      });
      return { status: response.statusCode, body: response.body };
    },
    reset: async (
      body: unknown,
      attempts: IIpRateLimit = new CountingIpRateLimit(),
    ) => {
      const response = await handleResetPassword(event(body), {
        attempts,
        resetPassword: new ResetPasswordUseCase(resets, users, cognito, clock),
      });
      return {
        status: response.statusCode,
        body: response.body ? JSON.parse(response.body) : undefined,
      };
    },
  };
};

const INVALID_TOKEN = {
  message: "Este enlace ya no sirve.",
  code: "INVALID_TOKEN",
};

test("con un correo que tiene cuenta, le llega un correo con el enlace a /reset-password#token=… y responde 202", async () => {
  const flow = resetFlow();

  const { status } = await flow.request({ email: " ANA@clinica.pe " });

  assert.equal(status, 202);
  assert.equal(flow.sent.length, 1);
  assert.equal(flow.sent[0]?.email, "ana@clinica.pe");
  assert.match(
    flow.lastToken(),
    new RegExp(`^${user.id}\\.[A-Za-z0-9_-]{43}$`),
  );
  // Sólo el hash del secreto queda guardado.
  const saved = flow.resets.byUser.get(user.id);
  assert.ok(saved);
  assert.equal(flow.lastToken().includes(saved.secretHash), false);
});

test("con un correo sin cuenta no se manda nada y responde el mismo 202", async () => {
  const flow = resetFlow();

  const { status, body } = await flow.request({ email: "nadie@clinica.pe" });
  const withAccount = await resetFlow().request({ email: "ana@clinica.pe" });

  assert.equal(status, 202);
  assert.equal(body, withAccount.body);
  assert.equal(flow.sent.length, 0);
  assert.equal(flow.resets.byUser.size, 0);
});

test("los dos 202 tardan al menos 1 segundo", async () => {
  for (const email of ["ana@clinica.pe", "nadie@clinica.pe"]) {
    const flow = resetFlow();
    flow.takes(300);

    await flow.request({ email });

    // Espera lo que falta para el segundo, y nada si ya pasó.
    assert.deepEqual(flow.waits, [700], email);
    const slow = resetFlow();
    slow.takes(1200);
    await slow.request({ email });
    assert.deepEqual(slow.waits, [], email);
  }
});

test("el 500 del pedido también tarda al menos 1 segundo", async () => {
  const flow = resetFlow();
  flow.takes(200);
  flow.resets.saveUnlessRequestedRecently = async () => {
    throw new Error("DynamoDB no disponible");
  };

  const { status } = await flow.request({ email: "ana@clinica.pe" });

  assert.equal(status, 500);
  assert.deepEqual(flow.waits, [800]);
});

test("el cuarto pedido de una IP en 10 minutos responde 429 y no manda nada", async () => {
  const flow = resetFlow();
  const attempts = new AllowingFirstAttempts(3);
  for (let index = 0; index < 3; index += 1) {
    assert.equal(
      (await flow.request({ email: "ana@clinica.pe" }, attempts)).status,
      202,
    );
    flow.advance(1);
  }

  const fourth = await flow.request({ email: "ana@clinica.pe" }, attempts);

  assert.equal(fourth.status, 429);
  assert.equal(flow.sent.length, 3);
  assert.deepEqual(attempts.ipAddresses.at(-1), "203.0.113.7");
});

test("pedir otro enlace invalida el anterior", async () => {
  const flow = resetFlow();
  await flow.request({ email: "ana@clinica.pe" });
  const first = flow.lastToken();
  flow.advance(1);
  await flow.request({ email: "ana@clinica.pe" });

  const withFirst = await flow.reset({ token: first, newPassword: NEW });

  assert.equal(withFirst.status, 400);
  assert.deepEqual(withFirst.body, INVALID_TOKEN);
  assert.equal(
    (await flow.reset({ token: flow.lastToken(), newPassword: NEW })).status,
    204,
  );
});

test("pedir otro enlace antes de un minuto responde 202, no manda otro correo y el anterior sigue sirviendo", async () => {
  const flow = resetFlow();
  await flow.request({ email: "ana@clinica.pe" });
  const first = flow.lastToken();

  const again = await flow.request({ email: "ana@clinica.pe" });

  assert.equal(again.status, 202);
  assert.equal(flow.sent.length, 1);
  assert.equal(
    (await flow.reset({ token: first, newPassword: NEW })).status,
    204,
  );
});

test("si la contraseña se guardó pero cerrar las sesiones falla dos veces, responde 500 con el mensaje que dice que la contraseña cambió", async () => {
  const flow = resetFlow();
  await flow.request({ email: "ana@clinica.pe" });
  let signOuts = 0;
  flow.cognito.signOutEverywhere = async () => {
    signOuts += 1;
    throw new Error("Cognito no disponible");
  };

  const { status, body } = await flow.reset({
    token: flow.lastToken(),
    newPassword: NEW,
  });

  assert.equal(status, 500);
  assert.deepEqual(body, {
    message:
      "Cambiamos tu contraseña, pero no pudimos cerrar tus otras sesiones. Inicia sesión de nuevo con tu contraseña nueva.",
  });
  assert.equal(signOuts, 2);
  assert.equal((await flow.signInWith(NEW)).kind, "accepted");
});

test("si cerrar las sesiones falla una vez, se reintenta y responde 204", async () => {
  const flow = resetFlow();
  await flow.request({ email: "ana@clinica.pe" });
  const signOut = flow.cognito.signOutEverywhere.bind(flow.cognito);
  let signOuts = 0;
  flow.cognito.signOutEverywhere = async (sub) => {
    signOuts += 1;
    if (signOuts === 1) throw new Error("Cognito no disponible");
    await signOut(sub);
  };

  const { status } = await flow.reset({
    token: flow.lastToken(),
    newPassword: NEW,
  });

  assert.equal(status, 204);
  assert.equal(signOuts, 2);
});

test("un correo inválido responde 400", async () => {
  const flow = resetFlow();

  assert.equal((await flow.request({ email: "no-es-correo" })).status, 400);
  assert.equal((await flow.request("no es json")).status, 400);
  assert.equal(flow.sent.length, 0);
});

test("con el último enlace, antes de la hora, guarda la contraseña nueva como definitiva, cierra todas las sesiones y responde 204", async () => {
  const flow = resetFlow();
  await flow.request({ email: "ana@clinica.pe" });
  flow.advance(59);

  const { status, body } = await flow.reset({
    token: flow.lastToken(),
    newPassword: NEW,
  });

  assert.equal(status, 204);
  assert.equal(body, undefined);
  assert.deepEqual(flow.cognito.passwordChanges, [COGNITO_SUB]);
});

test("después, iniciar sesión funciona con la nueva y no con la anterior, y un refresh token de antes ya no renueva la sesión", async () => {
  const flow = resetFlow();
  const before = await flow.signInWith(OLD);
  const oldRefreshToken =
    before.kind === "accepted" ? before.session.refreshToken : "";
  await flow.request({ email: "ana@clinica.pe" });

  await flow.reset({ token: flow.lastToken(), newPassword: NEW });

  assert.equal((await flow.signInWith(NEW)).kind, "accepted");
  assert.equal((await flow.signInWith(OLD)).kind, "rejected");
  assert.equal(await flow.cognito.refresh(oldRefreshToken), undefined);
});

test("el mismo enlace no sirve dos veces", async () => {
  const flow = resetFlow();
  await flow.request({ email: "ana@clinica.pe" });
  const token = flow.lastToken();
  await flow.reset({ token, newPassword: NEW });

  const again = await flow.reset({ token, newPassword: "otra-contraseña" });

  assert.equal(again.status, 400);
  assert.deepEqual(again.body, INVALID_TOKEN);
  assert.equal((await flow.signInWith(NEW)).kind, "accepted");
});

test("un enlace vencido, uno anterior al último o uno inventado responden 400 INVALID_TOKEN y no cambian nada", async () => {
  const expired = resetFlow();
  await expired.request({ email: "ana@clinica.pe" });
  expired.advance(60);
  const invented = resetFlow();
  await invented.request({ email: "ana@clinica.pe" });
  const realSecret = invented.lastToken().split(".")[1] ?? "";

  for (const [flow, token] of [
    [expired, expired.lastToken()],
    [invented, `${user.id}.${"A".repeat(43)}`],
    [invented, `01M6MSQWFCK15Q3X04AQEQ0SZZ.${realSecret}`],
    [invented, "no-es-un-token"],
    [invented, ""],
  ] as const) {
    const { status, body } = await flow.reset({ token, newPassword: NEW });

    assert.equal(status, 400, token);
    assert.deepEqual(body, INVALID_TOKEN, token);
    assert.deepEqual(flow.cognito.passwordChanges, [], token);
  }
});

test("una contraseña que no cumple las reglas responde 400 con su mensaje y no gasta el enlace", async () => {
  const flow = resetFlow();
  await flow.request({ email: "ana@clinica.pe" });
  const token = flow.lastToken();

  const { status, body } = await flow.reset({ token, newPassword: "corta" });

  assert.equal(status, 400);
  assert.equal(typeof body.message, "string");
  assert.notEqual(body.code, "INVALID_TOKEN");
  assert.deepEqual(flow.cognito.passwordChanges, []);
  assert.equal((await flow.reset({ token, newPassword: NEW })).status, 204);
});

test("el sexto intento de una IP en 1 minuto responde 429", async () => {
  const flow = resetFlow();
  const attempts = new AllowingFirstAttempts(5);
  for (let index = 0; index < 5; index += 1) {
    await flow.reset({ token: "inventado", newPassword: NEW }, attempts);
  }

  const sixth = await flow.reset(
    { token: "inventado", newPassword: NEW },
    attempts,
  );

  assert.equal(sixth.status, 429);
});

test("si Cognito falla después de gastar el enlace, responde 500 y pide otro enlace", async () => {
  const flow = resetFlow();
  await flow.request({ email: "ana@clinica.pe" });
  flow.cognito.setPassword = async () => {
    throw new Error("Cognito no disponible");
  };

  const { status, body } = await flow.reset({
    token: flow.lastToken(),
    newPassword: NEW,
  });

  assert.equal(status, 500);
  assert.deepEqual(body, {
    message: "No pudimos guardar tu contraseña. Pide otro enlace.",
  });
});

test("ni el token, ni el enlace, ni la contraseña aparecen en los logs", async () => {
  const logged: string[] = [];
  const original = {
    error: console.error,
    log: console.log,
    warn: console.warn,
  };
  for (const level of ["error", "log", "warn"] as const) {
    console[level] = (...args: unknown[]) => {
      logged.push(args.map(String).join(" "));
    };
  }
  let token = "";
  try {
    const flow = resetFlow();
    await flow.request({ email: "ana@clinica.pe" });
    token = flow.lastToken();
    flow.cognito.setPassword = async () => {
      throw new Error(`falló con ${token} y ${NEW}`);
    };
    await flow.reset({ token, newPassword: NEW });
    const failing = resetFlow();
    failing.resets.saveUnlessRequestedRecently = async () => {
      throw new Error("DynamoDB no disponible");
    };
    await failing.request({ email: "ana@clinica.pe" });
  } finally {
    Object.assign(console, original);
  }

  assert.ok(logged.length > 0);
  const secret = token.split(".")[1] ?? "";
  for (const line of logged) {
    for (const value of [secret, NEW, "reset-password#"]) {
      assert.equal(line.includes(value), false, line);
    }
  }
});
