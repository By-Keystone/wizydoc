import { randomBytes } from "node:crypto";
import { createServer } from "node:http";

const apiKey = process.env.FAKE_BACKEND_API_KEY;
const port = Number(process.env.FAKE_BACKEND_PORT);

const CORRECT_CODE = "482913";
const VERIFICATION_TOKEN_BYTES = 32;

const requests = [];
const tokensIssuedByEmail = new Map();
// Las sesiones que emitió el falso backend: ID token → correo y refresh
// token → correo. Un ID token o un refresh token que no está aquí no sirve.
const emailByIdToken = new Map();
const emailByRefreshToken = new Map();
const passwordByEmail = new Map();
const personalDataByEmail = new Map();
// «Tus datos» con este nombre responde 500, para probar el error del paso.
const FAILING_GIVEN_NAME = "Falla";
const planByEmail = new Map();
const emailsWithClinic = new Set();
const scheduleByEmail = new Map();
const emailsThatFinished = new Set();
// «Tu consultorio» con esta dirección hace fallar el guardado del horario.
const FAILING_SCHEDULE_ADDRESS = "FallaHorario";
const addressByEmail = new Map();
// «Tu consultorio» con esta especialidad responde 500.
const FAILING_SPECIALTY = "Falla";
// Quien guardó este nombre en «Tus datos» recibe 500 al guardar el plan.
const FAILING_PLAN_GIVEN_NAME = "FallaPlan";
// Las organizaciones vacías de «Crear organización», por correo.
const extraOrganizationsByEmail = new Map();
const ONBOARDING_ORGANIZATION_NAME = "Consultorio";
// Otro nombre que el de la organización, para distinguirlos en el panel.
const ONBOARDING_CLINIC_NAME = "Sede Miraflores";
const DUPLICATED_NAME_MESSAGE = "Ya tienes una organización con ese nombre.";
const BETA_PLAN_ONLY = "Durante la beta, todas las cuentas empiezan en Gratis.";

// Como `normalizeOrganizationName` de backend-infra, sin el caso de la ñ: no
// lo necesitan las pruebas.
function normalizeName(name) {
  return name
    .normalize("NFD")
    .replace(/\p{Mn}/gu, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

// El paso que calcula backend-infra (`onboardingStepOf`), hasta donde llega
// este falso backend.
function onboardingStepOf(email) {
  if (!personalDataByEmail.has(email)) return "PERSONAL_DATA";
  if (!planByEmail.has(email)) return "PLAN";
  if (!emailsWithClinic.has(email)) return "CLINIC";
  if (!emailsThatFinished.has(email)) return "SCHEDULE";
  return "COMPLETED";
}
const SESSION_EXPIRED_MESSAGE = "Tu sesión venció. Inicia sesión de nuevo.";

const NO_SESSION_EMAIL_PREFIX = "sinsesion";
const EXPIRED_VERIFICATION_MESSAGE =
  "Tu verificación venció. Vuelve a pedir el código.";
const SESSION_LIFETIME_SECONDS = 3600;

const forcedStatusByEmailPrefix = {
  limite: 429,
  caido: 500,
  gateway: 403,
  rechazado: 400,
};

function readBody(request) {
  return new Promise((resolve) => {
    let raw = "";
    request.on("data", (chunk) => {
      raw += chunk;
    });
    request.on("end", () => {
      try {
        resolve(JSON.parse(raw));
      } catch {
        resolve({});
      }
    });
  });
}

function sendJson(response, status, body) {
  response.writeHead(status, { "content-type": "application/json" });
  response.end(JSON.stringify(body));
}

function newToken() {
  return randomBytes(VERIFICATION_TOKEN_BYTES).toString("base64url");
}

// Registra una sesión nueva o renueva una: el ID token queda asociado al
// correo para que `GET /api/me` lo reconozca.
function issueTokens(email) {
  const idToken = newToken();
  emailByIdToken.set(idToken, email);
  return {
    idToken,
    accessToken: newToken(),
    expiresIn: SESSION_LIFETIME_SECONDS,
  };
}

function forcedStatusFor(email) {
  const prefix = Object.keys(forcedStatusByEmailPrefix).find((candidate) =>
    email.startsWith(candidate),
  );
  return prefix ? forcedStatusByEmailPrefix[prefix] : undefined;
}

function rejectForced(response, status) {
  if (status === 403) return sendJson(response, 403, { message: "Forbidden" });
  if (status === 429) {
    return sendJson(response, 429, { message: "Too Many Requests" });
  }
  if (status === 400) {
    return sendJson(response, 400, {
      message: "No pudimos enviar el código a ese correo.",
    });
  }
  return sendJson(response, status, { message: "Internal server error" });
}

const server = createServer(async (request, response) => {
  const url = new URL(request.url, "http://localhost");

  if (request.method === "GET" && url.pathname === "/health") {
    return sendJson(response, 200, { ok: true });
  }

  if (request.method === "GET" && url.pathname === "/__requests") {
    const email = url.searchParams.get("email");
    return sendJson(
      response,
      200,
      requests.filter((recorded) => recorded.email === email),
    );
  }

  // Sólo para las pruebas, para saltarse «Tu consultorio»: marca que la
  // cuenta de un correo ya tiene consultorio.
  if (request.method === "POST" && url.pathname === "/__clinic") {
    const { email = "" } = await readBody(request);
    emailsWithClinic.add(email);
    response.writeHead(204);
    return response.end();
  }

  // Sólo para las pruebas: revoca el refresh token de un correo, como si
  // hubiera vencido o se hubiera cerrado la sesión en otro lado.
  if (request.method === "POST" && url.pathname === "/__revoke") {
    const { email = "" } = await readBody(request);
    for (const [token, owner] of emailByRefreshToken) {
      if (owner === email) emailByRefreshToken.delete(token);
    }
    response.writeHead(204);
    return response.end();
  }

  if (request.headers["x-api-key"] !== apiKey) {
    return sendJson(response, 403, { message: "Forbidden" });
  }

  if (request.method === "POST" && url.pathname === "/api/auth/sign-up/code") {
    const { email = "" } = await readBody(request);
    requests.push({
      path: url.pathname,
      email,
      realIp: request.headers["x-real-ip"],
      userAgent: request.headers["user-agent"],
    });

    const forcedStatus = forcedStatusFor(email);
    if (forcedStatus) return rejectForced(response, forcedStatus);

    response.writeHead(202);
    return response.end();
  }

  if (
    request.method === "POST" &&
    url.pathname === "/api/auth/sign-up/code/verify"
  ) {
    const { email = "", code = "" } = await readBody(request);
    const forcedStatus = forcedStatusFor(email);
    const isCorrectCode = code === CORRECT_CODE;
    const verificationToken = randomBytes(VERIFICATION_TOKEN_BYTES).toString(
      "base64url",
    );
    requests.push({
      path: url.pathname,
      email,
      code,
      realIp: request.headers["x-real-ip"],
      userAgent: request.headers["user-agent"],
      verificationToken:
        isCorrectCode && !forcedStatus ? verificationToken : undefined,
    });

    if (forcedStatus && forcedStatus !== 400) {
      return rejectForced(response, forcedStatus);
    }
    if (!isCorrectCode) {
      return sendJson(response, 400, {
        message:
          "El código no es correcto o ya venció. Pide uno nuevo si lo necesitas.",
      });
    }
    tokensIssuedByEmail.set(email, verificationToken);
    return sendJson(response, 200, { verificationToken });
  }

  if (
    request.method === "POST" &&
    url.pathname === "/api/auth/sign-up/confirm"
  ) {
    const body = await readBody(request);
    const { email = "", verificationToken = "" } = body;
    const forcedStatus = forcedStatusFor(email);
    const isTokenOfThisEmail =
      verificationToken !== "" &&
      verificationToken === tokensIssuedByEmail.get(email);
    const isConfirmed = isTokenOfThisEmail && !forcedStatus;
    const session = isConfirmed
      ? { ...issueTokens(email), refreshToken: newToken() }
      : undefined;
    requests.push({
      path: url.pathname,
      email,
      verificationToken,
      bodyKeys: Object.keys(body).sort(),
      realIp: request.headers["x-real-ip"],
      userAgent: request.headers["user-agent"],
      session,
    });

    if (forcedStatus) return rejectForced(response, forcedStatus);
    if (!isTokenOfThisEmail) {
      return sendJson(response, 400, { message: EXPIRED_VERIFICATION_MESSAGE });
    }
    tokensIssuedByEmail.delete(email);
    emailByRefreshToken.set(session.refreshToken, email);
    passwordByEmail.set(email, body.password);
    if (email.startsWith(NO_SESSION_EMAIL_PREFIX)) {
      response.writeHead(204);
      return response.end();
    }
    return sendJson(response, 200, session);
  }

  if (request.method === "POST" && url.pathname === "/api/auth/sign-in") {
    const { email = "", password = "" } = await readBody(request);
    requests.push({ path: url.pathname, email });
    const forcedStatus = forcedStatusFor(email);
    if (forcedStatus) return rejectForced(response, forcedStatus);
    if (
      !passwordByEmail.has(email) ||
      passwordByEmail.get(email) !== password
    ) {
      return sendJson(response, 401, {
        message: "Correo o contraseña incorrectos.",
      });
    }
    const session = { ...issueTokens(email), refreshToken: newToken() };
    emailByRefreshToken.set(session.refreshToken, email);
    return sendJson(response, 200, session);
  }

  if (request.method === "PUT" && url.pathname === "/api/users/me") {
    const email = emailByIdToken.get(request.headers.authorization ?? "");
    const body = await readBody(request);
    requests.push({ path: url.pathname, email: email ?? "", body });
    if (!email) {
      return sendJson(response, 401, { message: SESSION_EXPIRED_MESSAGE });
    }
    if (body.givenName === FAILING_GIVEN_NAME) {
      return sendJson(response, 500, {
        message: "No pudimos guardar tus datos. Intenta de nuevo.",
      });
    }
    personalDataByEmail.set(email, body);
    return sendJson(response, 200, body);
  }

  if (
    request.method === "PUT" &&
    url.pathname === "/api/accounts/me/subscription"
  ) {
    const email = emailByIdToken.get(request.headers.authorization ?? "");
    const body = await readBody(request);
    requests.push({ path: url.pathname, email: email ?? "", body });
    if (!email) {
      return sendJson(response, 401, { message: SESSION_EXPIRED_MESSAGE });
    }
    if (personalDataByEmail.get(email)?.givenName === FAILING_PLAN_GIVEN_NAME) {
      return sendJson(response, 500, {
        message: "No pudimos guardar tu plan. Intenta de nuevo.",
      });
    }
    if (body.plan !== "FREE") {
      return sendJson(response, 400, { message: BETA_PLAN_ONLY });
    }
    planByEmail.set(email, body.plan);
    return sendJson(response, 200, { plan: body.plan });
  }

  if (request.method === "POST" && url.pathname === "/api/organizations") {
    const email = emailByIdToken.get(request.headers.authorization ?? "");
    const body = await readBody(request);
    requests.push({ path: url.pathname, email: email ?? "", body });
    if (!email) {
      return sendJson(response, 401, { message: SESSION_EXPIRED_MESSAGE });
    }
    if (body.specialty === FAILING_SPECIALTY) {
      return sendJson(response, 500, {
        message: "No pudimos crear tu consultorio. Intenta de nuevo.",
      });
    }
    emailsWithClinic.add(email);
    addressByEmail.set(email, body.address);
    return sendJson(response, 201, {
      organizationId: `org-${email}`,
      clinicId: `clinic-${email}`,
    });
  }

  const schedulePath = /^\/api\/clinics\/([^/]+)\/doctors\/me\/schedule$/.exec(
    url.pathname,
  );
  const sessionEmail = emailByIdToken.get(request.headers.authorization ?? "");

  if (request.method === "GET" && url.pathname === "/api/organizations") {
    // Con el método, para no mezclarlo con el POST de «Tu consultorio».
    requests.push({
      path: "GET /api/organizations",
      email: sessionEmail ?? "",
    });
    if (!sessionEmail) {
      return sendJson(response, 401, { message: SESSION_EXPIRED_MESSAGE });
    }
    const organizations = emailsWithClinic.has(sessionEmail)
      ? [
          {
            id: `org-${sessionEmail}`,
            name: "Consultorio",
            clinics: [
              {
                id: `clinic-${sessionEmail}`,
                name: "Consultorio",
                address: addressByEmail.get(sessionEmail) ?? "",
              },
            ],
          },
        ]
      : [];
    return sendJson(response, 200, { organizations });
  }

  if (
    request.method === "GET" &&
    url.pathname === "/api/users/me/memberships"
  ) {
    requests.push({ path: url.pathname, email: sessionEmail ?? "" });
    if (!sessionEmail) {
      return sendJson(response, 401, { message: SESSION_EXPIRED_MESSAGE });
    }
    // Como la policy de backend-infra: la ruta exige el onboarding terminado.
    const step = onboardingStepOf(sessionEmail);
    if (step !== "COMPLETED") {
      return sendJson(response, 403, {
        message: "Termina de crear tu cuenta para continuar.",
        onboardingStep: step,
      });
    }
    // El dueño que hizo el onboarding: `ADMIN` de la organización y médico de
    // su sede, como en la spec.
    const onboarding = emailsWithClinic.has(sessionEmail)
      ? [
          {
            id: `org-${sessionEmail}`,
            name: ONBOARDING_ORGANIZATION_NAME,
            role: "ADMIN",
            clinics: [
              {
                id: `clinic-${sessionEmail}`,
                name: ONBOARDING_CLINIC_NAME,
                address: addressByEmail.get(sessionEmail) ?? "",
                role: "ADMIN",
                accessVia: "INHERITED_FROM_ORG",
                attends: true,
              },
            ],
          },
        ]
      : [];
    const extra = (extraOrganizationsByEmail.get(sessionEmail) ?? []).map(
      (organization) => ({ ...organization, role: "ADMIN", clinics: [] }),
    );
    const organizations = [...onboarding, ...extra].sort((a, b) =>
      a.name.localeCompare(b.name, "es"),
    );
    return sendJson(response, 200, { organizations });
  }

  if (
    request.method === "POST" &&
    url.pathname === "/api/accounts/me/organizations"
  ) {
    const body = await readBody(request);
    requests.push({ path: url.pathname, email: sessionEmail ?? "", body });
    if (!sessionEmail) {
      return sendJson(response, 401, { message: SESSION_EXPIRED_MESSAGE });
    }
    const name = String(body.name ?? "").trim();
    const extra = extraOrganizationsByEmail.get(sessionEmail) ?? [];
    const taken = [
      ...(emailsWithClinic.has(sessionEmail)
        ? [ONBOARDING_ORGANIZATION_NAME]
        : []),
      ...extra.map((organization) => organization.name),
    ].map(normalizeName);
    if (taken.includes(normalizeName(name))) {
      return sendJson(response, 409, { message: DUPLICATED_NAME_MESSAGE });
    }
    const organizationId = `org-${sessionEmail}-${extra.length + 1}`;
    extraOrganizationsByEmail.set(sessionEmail, [
      ...extra,
      { id: organizationId, name },
    ]);
    return sendJson(response, 201, { organizationId });
  }

  const summaryPath = /^\/api\/organizations\/([^/]+)\/summary$/.exec(
    url.pathname,
  );
  if (request.method === "GET" && summaryPath) {
    requests.push({ path: url.pathname, email: sessionEmail ?? "" });
    if (!sessionEmail) {
      return sendJson(response, 401, { message: SESSION_EXPIRED_MESSAGE });
    }
    const organizationId = decodeURIComponent(summaryPath[1]);
    const extra = extraOrganizationsByEmail.get(sessionEmail) ?? [];
    const isOnboardingOrganization =
      organizationId === `org-${sessionEmail}` &&
      emailsWithClinic.has(sessionEmail);
    if (
      !isOnboardingOrganization &&
      !extra.some(({ id }) => id === organizationId)
    ) {
      return sendJson(response, 404, {
        message: "No encontramos lo que buscas.",
      });
    }
    // Aquí toda organización es del `ADMIN` que la creó: el 403 de un miembro
    // que no es `ADMIN` no se modela, porque la página sólo pide el resumen
    // para el `ADMIN`.
    // Como backend-infra: el dueño atiende en su sede y cuenta como médico
    // sólo si guardó su horario. Las organizaciones de «Crear organización»
    // no tienen sedes.
    return sendJson(response, 200, {
      clinicCount: isOnboardingOrganization ? 1 : 0,
      doctorCount:
        isOnboardingOrganization && scheduleByEmail.has(sessionEmail) ? 1 : 0,
    });
  }

  if (schedulePath) {
    const clinicId = decodeURIComponent(schedulePath[1]);
    const body = request.method === "PUT" ? await readBody(request) : undefined;
    requests.push({
      path: `${request.method} schedule`,
      email: sessionEmail ?? "",
      clinicId,
      body,
    });
    if (!sessionEmail) {
      return sendJson(response, 401, { message: SESSION_EXPIRED_MESSAGE });
    }
    if (clinicId !== `clinic-${sessionEmail}`) {
      return sendJson(response, 404, {
        message: "No encontramos lo que buscas.",
      });
    }
    if (request.method === "GET") {
      return sendJson(response, 200, {
        weeklySchedule: scheduleByEmail.get(sessionEmail) ?? null,
      });
    }
    if (addressByEmail.get(sessionEmail) === FAILING_SCHEDULE_ADDRESS) {
      return sendJson(response, 500, {
        message: "No pudimos guardar tu horario. Intenta de nuevo.",
      });
    }
    scheduleByEmail.set(sessionEmail, body.weeklySchedule);
    return sendJson(response, 200, { weeklySchedule: body.weeklySchedule });
  }

  if (
    request.method === "POST" &&
    url.pathname === "/api/users/me/onboarding/complete"
  ) {
    requests.push({ path: url.pathname, email: sessionEmail ?? "" });
    if (!sessionEmail) {
      return sendJson(response, 401, { message: SESSION_EXPIRED_MESSAGE });
    }
    const step = onboardingStepOf(sessionEmail);
    if (step !== "SCHEDULE" && step !== "COMPLETED") {
      return sendJson(response, 409, {
        message: "Te falta completar un paso.",
        onboardingStep: step,
      });
    }
    emailsThatFinished.add(sessionEmail);
    return sendJson(response, 200, { onboardingStep: "COMPLETED" });
  }

  if (request.method === "POST" && url.pathname === "/api/auth/sign-out") {
    const { refreshToken = "" } = await readBody(request);
    const email = emailByRefreshToken.get(refreshToken) ?? "";
    requests.push({ path: url.pathname, email });
    emailByRefreshToken.delete(refreshToken);
    response.writeHead(204);
    return response.end();
  }

  if (request.method === "GET" && url.pathname === "/api/me") {
    // El contrato es el token solo, sin `Bearer`.
    const authorization = request.headers.authorization ?? "";
    const email = emailByIdToken.get(authorization);
    requests.push({
      path: url.pathname,
      email: email ?? "",
      authorization,
    });
    if (!email) {
      return sendJson(response, 401, { message: SESSION_EXPIRED_MESSAGE });
    }
    const personalData = personalDataByEmail.get(email);
    return sendJson(response, 200, {
      id: `user-${email}`,
      email,
      givenName: personalData?.givenName ?? null,
      familyName: personalData?.familyName ?? null,
      phone: personalData?.phone ?? null,
      treatment: personalData?.treatment ?? null,
      accountId: `account-${email}`,
      isAccountOwner: true,
      onboardingStep: onboardingStepOf(email),
    });
  }

  if (request.method === "POST" && url.pathname === "/api/auth/token/refresh") {
    const { refreshToken = "" } = await readBody(request);
    const email = emailByRefreshToken.get(refreshToken);
    requests.push({ path: url.pathname, email: email ?? "" });
    if (!email) {
      return sendJson(response, 401, { message: SESSION_EXPIRED_MESSAGE });
    }
    const forcedStatus = forcedStatusFor(email);
    if (forcedStatus) return rejectForced(response, forcedStatus);
    return sendJson(response, 200, issueTokens(email));
  }

  return sendJson(response, 404, { message: "Not found" });
});

server.listen(port, "127.0.0.1");
