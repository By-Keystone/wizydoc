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
const resetTokenByEmail = new Map();
const CROCKFORD = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
// `<ULID>.<43 caracteres base64url>`, como backend-infra.
const newResetToken = () =>
  `01${Array.from(randomBytes(24), (byte) => CROCKFORD[byte % 32]).join("")}.${randomBytes(32).toString("base64url")}`;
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
// «Tu consultorio» con esta dirección responde 500 (la especialidad se elige
// de la lista).
const FAILING_CLINIC_ADDRESS = "FallaConsultorio";
// La lista fija de especialidades (un extracto); con `sinlista` en el correo,
// no carga.
const SPECIALTIES = [
  "Cardiología",
  "Dermatología",
  "Ginecología y obstetricia",
  "Medicina general",
  "Pediatría",
];
// Quien guardó este nombre en «Tus datos» recibe 500 al guardar el plan.
const FAILING_PLAN_GIVEN_NAME = "FallaPlan";
// Las organizaciones vacías de «Crear organización», por correo.
const extraOrganizationsByEmail = new Map();
const ONBOARDING_ORGANIZATION_NAME = "Consultorio";
// Otro nombre que el de la organización, para distinguirlos en el panel.
const ONBOARDING_CLINIC_NAME = "Sede Miraflores";
const DUPLICATED_NAME_MESSAGE = "Ya tienes una organización con ese nombre.";
// El portal de reservas: los médicos de toda sede, el contacto de una sede
// con el link cerrado y el paciente cuya reserva responde 400.
const BOOKING_DOCTORS = [
  { id: "doc-ana", displayName: "Dra. Ana Pérez", specialties: ["Pediatría"] },
  { id: "doc-luis", displayName: "Luis Ramos", specialties: ["Cardiología"] },
];
const BOOKING_PATIENT_CONTACT = "+51987654321";
const REJECTED_PATIENT_NAME = "Rechazado";
const REJECTED_PATIENT_MESSAGE = "Revisa tu fecha de nacimiento";
const closedBookingClinics = new Set();
// Las especialidades del dueño en la sede del onboarding.
const specialtiesByEmail = new Map();
// El «WhatsApp o teléfono para pacientes» por sede
// (docs/features/contacto-sede-serverless).
const phoneByClinic = new Map();
const INVALID_CLINIC_PHONE =
  "Escribe un celular de 9 dígitos que empiece con 9, o un fijo con su código de ciudad.";
// Sólo los celulares de las reglas de backend-infra: basta para las pruebas.
const normalizeClinicPhone = (raw) => {
  const digits = raw.replace(/\D/g, "").replace(/^51(?=\d{9}$)/, "");
  return /^9\d{8}$/.test(digits) ? `+51${digits}` : null;
};
const TODAY_APPOINTMENTS = [
  {
    id: "cita-hoy-1",
    scheduledAt: "2026-12-23T14:00:00.000Z",
    time: "09:00",
    durationMinutes: 30,
    status: "PENDING",
    specialty: "Pediatría",
    patient: { name: "Luis", lastName: "Ramos", phone: "+51987654321" },
    doctor: { name: "Ana", lastName: "Dueña", displayName: "Dra. Dueña" },
  },
  {
    id: "cita-hoy-2",
    scheduledAt: "2026-12-23T16:00:00.000Z",
    time: "11:00",
    durationMinutes: 30,
    status: "CANCELLED",
    specialty: "Pediatría",
    patient: { name: "Rosa", lastName: "Quispe", phone: "+51911222333" },
    doctor: { name: "Ana", lastName: "Dueña", displayName: "Dra. Dueña" },
  },
];
// El link de autogestión (docs/features/autogestion-serverless/plan.md): las
// citas que crean las pruebas con `/__appointment`, por token.
const managedByToken = new Map();
const MANAGE_SLOT_TIMES = ["09:00", "09:30", "10:00", "10:30"];
const CANCELLATION_REASONS = [
  "UNEXPECTED_EVENT",
  "CANNOT_MAKE_IT",
  "NO_LONGER_NEEDED",
  "SEEN_ELSEWHERE",
  "BOOKED_BY_MISTAKE",
];
const HOUR_MS = 3_600_000;
// Las horas de pared de la sede son de Lima, sin horario de verano.
const limaInstant = (date, time) => new Date(`${date}T${time}:00-05:00`);
const hoursUntil = (date, time) =>
  (limaInstant(date, time).getTime() - Date.now()) / HOUR_MS;
const isActiveAppointment = ({ status }) =>
  status === "PENDING" || status === "CONFIRMED";
const rescheduleBlockOf = (appointment) => {
  if (hoursUntil(appointment.date, appointment.time) < 12) return "DEADLINE";
  return appointment.rescheduleCount >= 1 ? "LIMIT" : null;
};
const managedView = (appointment) => ({
  status: appointment.status,
  clinicId: appointment.clinicId,
  specialty: "Pediatría",
  doctorName: "Dra. Ana Rojas",
  clinicName: ONBOARDING_CLINIC_NAME,
  clinicAddress: "Av. Larco 123",
  date: appointment.date,
  time: appointment.time,
  durationMinutes: 30,
  canCancel:
    isActiveAppointment(appointment) &&
    hoursUntil(appointment.date, appointment.time) >= 12,
  rescheduleBlockedBy: rescheduleBlockOf(appointment),
});
const LESS_THAN_NOTICE =
  "Ya no puedes cambiar esta cita desde este enlace porque faltan menos de 12 horas.";
const APPOINTMENT_CHANGED =
  "Tu cita cambió mientras elegías. Alguien canceló o reprogramó esta cita desde otra pestaña o dispositivo. Recarga para ver cómo quedó.";
const ALREADY_RESCHEDULED =
  "Esta cita ya se reprogramó una vez y no se puede volver a reprogramar. Si necesitas otro horario, cancélala y reserva de nuevo.";
const addDaysTo = (date, days) => {
  const next = new Date(`${date}T12:00:00Z`);
  next.setUTCDate(next.getUTCDate() + days);
  return next.toISOString().slice(0, 10);
};
// Inicio de la sede: con `medico` en el correo, el dueño entra a su sede como
// médico sin `ADMIN`; con `tope`, su cuenta llegó al tope del mes.
const isClinicDoctorOnly = (email) => email.includes("medico");
// Con `asistente`, un miembro de la sede sin rol sanitario (`USER`).
const isClinicAssistant = (email) => email.includes("asistente");
const clinicOnlyRole = (email) =>
  isClinicDoctorOnly(email)
    ? "DOCTOR"
    : isClinicAssistant(email)
      ? "USER"
      : null;
const reachedCap = (email) => email.includes("tope");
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

// Los pacientes de cada cuenta del falso backend: 25, para que haya una
// segunda página (de a 20, como backend-infra), de la ficha más nueva a la
// más antigua.
const patientsByEmail = new Map();
const PATIENTS_PER_PAGE = 20;
const SEEDED_NAMES = [
  ["Lucía", "Núñez"],
  ["Ana", "Rojas"],
  ["José", "Pérez"],
];

function patientsOf(email) {
  if (!patientsByEmail.has(email)) {
    const patients = Array.from({ length: 25 }, (_, index) => {
      const n = 25 - index;
      const [name, lastName] = SEEDED_NAMES[n - 1] ?? [
        `Paciente${n}`,
        "Torres",
      ];
      return {
        id: `patient-${String(n).padStart(2, "0")}`,
        name,
        lastName,
        email: `paciente${n}@example.com`,
        phone: `+51 987 654 ${String(n).padStart(3, "0")}`,
        documentType: "DNI",
        documentNumber: `4000${String(n).padStart(4, "0")}`,
        birthDate: "1990-05-04",
        sex: null,
        emergencyContact: null,
        insurer: null,
        bloodType: null,
        allergies: [],
        background: null,
        medications: null,
        allergiesReviewedAt: null,
        updatedAt: "2026-11-02T14:00:00.000Z",
        updatedBy: null,
      };
    });
    patientsByEmail.set(email, patients);
  }
  return patientsByEmail.get(email);
}

const normalized = (text) =>
  text
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .trim()
    .replace(/\s+/g, " ");

function matchesPatient(patient, term) {
  const digits = term.replace(/\D/g, "");
  const words = normalized(
    `${patient.name} ${patient.lastName} ${patient.documentNumber}`,
  );
  return (
    term.split(" ").every((word) => words.includes(word)) ||
    (digits.length >= 2 &&
      digits === term.replaceAll(" ", "") &&
      (patient.phone.replace(/\D/g, "").includes(digits) ||
        patient.documentNumber.includes(digits)))
  );
}

const PATIENT_METRICS = {
  totalAppointments: 2,
  completedCount: 1,
  noShowCount: 0,
  firstVisitAt: "2026-10-01T15:00:00.000Z",
  lastVisitAt: "2026-10-01T15:00:00.000Z",
  nextAppointmentAt: "2027-01-12T15:00:00.000Z",
};

function patientsPage(patients, from) {
  const start = from ? patients.findIndex(({ id }) => id === from) + 1 : 0;
  const page = patients.slice(start, start + PATIENTS_PER_PAGE);
  const hasMore = start + PATIENTS_PER_PAGE < patients.length;
  return {
    data: page.map((patient) => ({
      id: patient.id,
      name: patient.name,
      lastName: patient.lastName,
      email: patient.email,
      phone: patient.phone,
      documentType: patient.documentType,
      documentNumber: patient.documentNumber,
      birthDate: patient.birthDate,
      ...PATIENT_METRICS,
    })),
    hasMore,
    nextFrom: hasMore ? (page.at(-1)?.id ?? null) : null,
  };
}

function patientDetail(patient) {
  return {
    patient: { ...patient },
    history: [
      {
        id: "appointment-2",
        scheduledAt: "2027-01-12T15:00:00.000Z",
        status: "PENDING",
        specialty: "Pediatría",
        durationMinutes: 30,
        clinicName: ONBOARDING_CLINIC_NAME,
        doctorName: "Dra. Ana Rojas",
      },
      {
        id: "appointment-1",
        scheduledAt: "2026-10-01T15:00:00.000Z",
        status: "COMPLETED",
        specialty: "Pediatría",
        durationMinutes: 30,
        clinicName: ONBOARDING_CLINIC_NAME,
        doctorName: "Dra. Ana Rojas",
      },
    ],
    metrics: PATIENT_METRICS,
  };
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

  // Sólo para las pruebas: crea una cita con su link. `plan: "FREE"` la deja
  // como de una cuenta que bajó a Gratis; `takenSlots` son horarios que otro
  // paciente toma al reprogramar.
  if (request.method === "POST" && url.pathname === "/__appointment") {
    const seed = await readBody(request);
    managedByToken.set(seed.token, {
      status: "PENDING",
      rescheduleCount: 0,
      plan: "CONSULTORIO",
      clinicId: "clinic-autogestion",
      takenSlots: [],
      ipByRoute: {},
      ...seed,
    });
    response.writeHead(204);
    return response.end();
  }

  // Sólo para las pruebas: la cita del link y la IP con que llegó cada ruta.
  if (request.method === "GET" && url.pathname === "/__appointment") {
    const appointment = managedByToken.get(url.searchParams.get("token"));
    return appointment
      ? sendJson(response, 200, appointment)
      : sendJson(response, 404, { message: "No existe" });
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

  // Recuperar la contraseña (docs/features/recuperar-contrasena-serverless):
  // el token tiene la forma de backend-infra, y las pruebas lo leen de
  // `/__requests`. Sólo sirve el último y una sola vez. Con `limite` al
  // principio del correo, 429, como en el registro.
  if (
    request.method === "POST" &&
    url.pathname === "/api/auth/password-reset"
  ) {
    const { email = "" } = await readBody(request);
    const hasAccount = passwordByEmail.has(email);
    const token = hasAccount ? newResetToken() : undefined;
    if (token) resetTokenByEmail.set(email, token);
    requests.push({
      path: url.pathname,
      email,
      token,
      realIp: request.headers["x-real-ip"],
    });
    const forcedStatus = forcedStatusFor(email);
    if (forcedStatus) return rejectForced(response, forcedStatus);
    response.writeHead(202);
    return response.end();
  }

  if (
    request.method === "POST" &&
    url.pathname === "/api/auth/password-reset/confirm"
  ) {
    const { token = "", newPassword = "" } = await readBody(request);
    const email = [...resetTokenByEmail].find(
      ([, pending]) => pending === token,
    )?.[0];
    requests.push({ path: url.pathname, email: email ?? "" });
    if (typeof newPassword !== "string" || newPassword.length < 8) {
      return sendJson(response, 400, {
        message: "La contraseña debe tener al menos 8 caracteres",
      });
    }
    if (!email) {
      return sendJson(response, 400, {
        message: "Este enlace ya no sirve.",
        code: "INVALID_TOKEN",
      });
    }
    resetTokenByEmail.delete(email);
    passwordByEmail.set(email, newPassword);
    // Como backend-infra: se cierran todas las sesiones.
    for (const tokens of [emailByIdToken, emailByRefreshToken]) {
      for (const [sessionToken, owner] of tokens) {
        if (owner === email) tokens.delete(sessionToken);
      }
    }
    response.writeHead(204);
    return response.end();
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

  // Como backend-infra: cierra todas las sesiones de la cuenta y entrega una
  // nueva. Si platform no guarda la nueva, la próxima página va al login.
  if (request.method === "POST" && url.pathname === "/api/users/me/password") {
    const email = emailByIdToken.get(request.headers.authorization ?? "");
    const body = await readBody(request);
    requests.push({ path: url.pathname, email: email ?? "", body });
    if (!email) {
      return sendJson(response, 401, { message: SESSION_EXPIRED_MESSAGE });
    }
    if (passwordByEmail.get(email) !== body.currentPassword) {
      return sendJson(response, 400, {
        message: "La contraseña actual no es correcta.",
        code: "WRONG_CURRENT_PASSWORD",
      });
    }
    passwordByEmail.set(email, body.newPassword);
    for (const tokens of [emailByIdToken, emailByRefreshToken]) {
      for (const [token, owner] of tokens) {
        if (owner === email) tokens.delete(token);
      }
    }
    const session = { ...issueTokens(email), refreshToken: newToken() };
    emailByRefreshToken.set(session.refreshToken, email);
    return sendJson(response, 200, session);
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

  if (request.method === "GET" && url.pathname === "/api/specialties") {
    const email = emailByIdToken.get(request.headers.authorization ?? "");
    if (!email) {
      return sendJson(response, 401, { message: SESSION_EXPIRED_MESSAGE });
    }
    if (email.includes("sinlista")) {
      return sendJson(response, 500, {
        message: "No pudimos cargar las especialidades. Intenta de nuevo.",
      });
    }
    return sendJson(response, 200, { specialties: SPECIALTIES });
  }

  if (request.method === "POST" && url.pathname === "/api/organizations") {
    const email = emailByIdToken.get(request.headers.authorization ?? "");
    const body = await readBody(request);
    requests.push({ path: url.pathname, email: email ?? "", body });
    if (!email) {
      return sendJson(response, 401, { message: SESSION_EXPIRED_MESSAGE });
    }
    if (body.address === FAILING_CLINIC_ADDRESS) {
      return sendJson(response, 500, {
        message: "No pudimos crear tu consultorio. Intenta de nuevo.",
      });
    }
    emailsWithClinic.add(email);
    addressByEmail.set(email, body.address);
    specialtiesByEmail.set(email, [body.specialty]);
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
            // Con `medico`, el médico invitado sólo a la sede.
            role: clinicOnlyRole(sessionEmail) ? null : "ADMIN",
            clinics: [
              {
                id: `clinic-${sessionEmail}`,
                name: ONBOARDING_CLINIC_NAME,
                address: addressByEmail.get(sessionEmail) ?? "",
                ...(clinicOnlyRole(sessionEmail)
                  ? { role: clinicOnlyRole(sessionEmail), accessVia: "DIRECT" }
                  : { role: "ADMIN", accessVia: "INHERITED_FROM_ORG" }),
                attends: !isClinicAssistant(sessionEmail),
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

  // Las especialidades del dueño en su sede (docs/features/
  // especialidades-serverless). Con `medico` en el correo, el médico invitado
  // sólo a la sede: las ve y no las cambia.
  const specialtiesPath =
    /^\/api\/clinics\/([^/]+)\/doctors\/me\/specialties$/.exec(url.pathname);
  if (specialtiesPath) {
    const body = request.method === "PUT" ? await readBody(request) : undefined;
    requests.push({
      path: `${request.method} specialties`,
      email: sessionEmail ?? "",
      body,
    });
    if (!sessionEmail) {
      return sendJson(response, 401, { message: SESSION_EXPIRED_MESSAGE });
    }
    if (decodeURIComponent(specialtiesPath[1]) !== `clinic-${sessionEmail}`) {
      return sendJson(response, 404, {
        message: "No encontramos lo que buscas.",
      });
    }
    // `fallaguia` en el correo: la guía de Inicio no puede leerlas.
    if (request.method === "GET" && sessionEmail.includes("fallaguia")) {
      return sendJson(response, 500, {
        message: "No pudimos cargar tus especialidades. Intenta de nuevo.",
      });
    }
    const canEdit = !isClinicDoctorOnly(sessionEmail);
    if (request.method === "PUT") {
      if (!canEdit) {
        return sendJson(response, 403, {
          message: "No tienes permiso para hacer esto.",
        });
      }
      const names = body?.specialties;
      if (
        !Array.isArray(names) ||
        names.length < 1 ||
        names.length > 5 ||
        new Set(names).size !== names.length ||
        names.some((name) => !SPECIALTIES.includes(name))
      ) {
        return sendJson(response, 400, {
          message: "Elige de 1 a 5 especialidades de la lista.",
        });
      }
      specialtiesByEmail.set(sessionEmail, names);
    }
    return sendJson(response, 200, {
      specialties: specialtiesByEmail.get(sessionEmail) ?? [],
      canEdit,
    });
  }

  // Los usuarios (docs/features/usuarios-serverless/plan.md, D-7): el dueño
  // del onboarding y una recepcionista invitada, sin contraseña todavía. Sólo
  // un ADMIN del recurso: el médico invitado (`medico`) recibe 403.
  const usersPath = /^\/api\/(clinics|organizations)\/([^/]+)\/users$/.exec(
    url.pathname,
  );
  if (request.method === "GET" && usersPath) {
    requests.push({ path: url.pathname, email: sessionEmail ?? "" });
    if (!sessionEmail) {
      return sendJson(response, 401, { message: SESSION_EXPIRED_MESSAGE });
    }
    const [, kind, resourceId] = usersPath;
    const ownResource =
      kind === "clinics" ? `clinic-${sessionEmail}` : `org-${sessionEmail}`;
    if (decodeURIComponent(resourceId) !== ownResource) {
      return sendJson(response, 404, {
        message: "No encontramos lo que buscas.",
      });
    }
    if (clinicOnlyRole(sessionEmail)) {
      return sendJson(response, 403, {
        message: "No tienes permiso para hacer esto.",
      });
    }
    const owner = personalDataByEmail.get(sessionEmail) ?? {};
    const ownerRow = {
      name: owner.givenName ?? "",
      lastName: owner.familyName ?? "",
      email: sessionEmail,
      phone: owner.phone ?? "",
    };
    const reception = {
      name: "Rosa",
      lastName: "Quispe",
      email: `recepcion.${sessionEmail}`,
      phone: "+51911222333",
    };
    if (kind === "clinics") {
      return sendJson(response, 200, [
        {
          ...ownerRow,
          userId: `user-${sessionEmail}`,
          role: "DOCTOR",
          specialties: specialtiesByEmail.get(sessionEmail) ?? [],
        },
        {
          ...reception,
          userId: "user-recepcion",
          role: "USER",
          specialties: [],
        },
      ]);
    }
    return sendJson(response, 200, [
      {
        ...ownerRow,
        invitationStatus: null,
        accesses: [
          { clinicId: null, clinicName: null, role: "ADMIN" },
          {
            clinicId: `clinic-${sessionEmail}`,
            clinicName: ONBOARDING_CLINIC_NAME,
            role: "DOCTOR",
          },
        ],
      },
      {
        ...reception,
        invitationStatus: "pending",
        accesses: [
          {
            clinicId: `clinic-${sessionEmail}`,
            clinicName: ONBOARDING_CLINIC_NAME,
            role: "USER",
          },
        ],
      },
    ]);
  }

  // Los pacientes (docs/features/pacientes-serverless/plan.md, D-7): la sede y
  // la organización del onboarding ven los mismos, sembrados la primera vez.
  // Con `gratis` en el correo, todas las rutas responden 402.
  const patientsPath =
    /^\/api\/(clinics|organizations)\/([^/]+)\/patients(?:\/([^/]+))?$/.exec(
      url.pathname,
    );
  if (patientsPath) {
    const body = request.method === "GET" ? undefined : await readBody(request);
    requests.push({ path: url.pathname, email: sessionEmail ?? "", body });
    if (!sessionEmail) {
      return sendJson(response, 401, { message: SESSION_EXPIRED_MESSAGE });
    }
    const [, kind, resourceId, rest] = patientsPath;
    const ownResource =
      kind === "clinics" ? `clinic-${sessionEmail}` : `org-${sessionEmail}`;
    const notFound = () =>
      sendJson(response, 404, { message: "No encontramos lo que buscas." });
    if (decodeURIComponent(resourceId) !== ownResource) return notFound();
    if (kind === "organizations" && clinicOnlyRole(sessionEmail)) {
      return notFound();
    }
    if (sessionEmail.includes("gratis")) {
      return sendJson(response, 402, {
        message: "Tu plan no incluye la ficha del paciente.",
      });
    }
    const patients = patientsOf(sessionEmail);
    if (request.method === "GET" && rest === undefined) {
      return sendJson(
        response,
        200,
        patientsPage(patients, url.searchParams.get("from")),
      );
    }
    if (request.method === "POST" && rest === "search") {
      const term = normalized(String(body?.search ?? ""));
      if (term.replaceAll(" ", "").length < 2) {
        return sendJson(response, 400, {
          message: "Escribe al menos 2 letras o números",
        });
      }
      return sendJson(
        response,
        200,
        patientsPage(
          patients.filter((patient) => matchesPatient(patient, term)),
          body?.from ?? null,
        ),
      );
    }
    const patient = patients.find(
      ({ id }) => id === decodeURIComponent(rest ?? ""),
    );
    if (!patient) return notFound();
    if (request.method === "GET") {
      return sendJson(response, 200, { data: patientDetail(patient) });
    }
    if (request.method === "PATCH") {
      // El 403 y el 400 son los de backend-infra; el formulario no llega a
      // ellos (no manda datos de salud sin permiso y valida el correo), pero
      // quedan para que el falso backend responda como el de verdad.
      const health = [
        "bloodType",
        "allergies",
        "background",
        "medications",
        "allergiesReviewed",
      ];
      if (
        isClinicAssistant(sessionEmail) &&
        health.some((field) => body?.[field] !== undefined)
      ) {
        return sendJson(response, 403, {
          message: "Solo el personal sanitario puede editar los datos de salud",
        });
      }
      if (body?.email !== undefined && !String(body.email).includes("@")) {
        return sendJson(response, 400, { message: "Escribe un correo válido" });
      }
      const {
        allergiesReviewed,
        documentNumber: _document,
        ...fields
      } = body ?? {};
      Object.assign(patient, fields);
      if (allergiesReviewed || (fields.allergies?.length ?? 0) > 0) {
        patient.allergiesReviewedAt ??= new Date().toISOString();
      } else if (allergiesReviewed === false) {
        patient.allergiesReviewedAt = null;
      }
      patient.updatedAt = new Date().toISOString();
      response.writeHead(204);
      return response.end();
    }
  }

  // Inicio de la sede (docs/features/inicio-sede-citas-metricas): las citas
  // de hoy de la sede del onboarding y sus métricas. Las métricas son de
  // Clínica: las tiene quien lleva `clinica` en el correo; el resto es Gratis
  // y recibe 402, como backend-infra.
  const clinicHomePath =
    /^\/api\/clinics\/([^/]+)\/(metrics|appointments\/today)$/.exec(
      url.pathname,
    );
  if (request.method === "GET" && clinicHomePath) {
    requests.push({ path: url.pathname, email: sessionEmail ?? "" });
    if (!sessionEmail) {
      return sendJson(response, 401, { message: SESSION_EXPIRED_MESSAGE });
    }
    if (decodeURIComponent(clinicHomePath[1]) !== `clinic-${sessionEmail}`) {
      return sendJson(response, 404, {
        message: "No encontramos lo que buscas.",
      });
    }
    if (clinicHomePath[2] === "metrics") {
      if (!sessionEmail.includes("clinica")) {
        return sendJson(response, 402, {
          message: "Tu plan no incluye las métricas de la sede.",
        });
      }
      return sendJson(
        response,
        200,
        isClinicDoctorOnly(sessionEmail)
          ? { appointments: 1 }
          : { appointments: 2, doctors: 1, memberships: 2 },
      );
    }
    return sendJson(response, 200, {
      appointments: sessionEmail.includes("sincitas") ? [] : TODAY_APPOINTMENTS,
    });
  }

  const phonePath = /^\/api\/clinics\/([^/]+)\/patient-contact$/.exec(
    url.pathname,
  );
  if (request.method === "PUT" && phonePath) {
    const body = await readBody(request);
    requests.push({ path: url.pathname, email: sessionEmail ?? "", body });
    if (!sessionEmail) {
      return sendJson(response, 401, { message: SESSION_EXPIRED_MESSAGE });
    }
    const clinicId = decodeURIComponent(phonePath[1]);
    if (clinicId !== `clinic-${sessionEmail}`) {
      return sendJson(response, 404, {
        message: "No encontramos lo que buscas.",
      });
    }
    if (isClinicDoctorOnly(sessionEmail)) {
      return sendJson(response, 403, {
        message: "No tienes permiso para hacer esto.",
      });
    }
    const raw = body?.patientContact;
    if (raw === null || (typeof raw === "string" && raw.trim() === "")) {
      phoneByClinic.delete(clinicId);
      return sendJson(response, 200, { patientContact: null });
    }
    const phone = typeof raw === "string" ? normalizeClinicPhone(raw) : null;
    if (!phone) {
      return sendJson(response, 400, { message: INVALID_CLINIC_PHONE });
    }
    phoneByClinic.set(clinicId, phone);
    return sendJson(response, 200, { patientContact: phone });
  }

  // El uso del mes de Inicio de la sede (docs/features/inicio-sede-uso-mes):
  // 8 de 10 en Gratis; con `tope` en el correo, 10 de 10 y 3 reservas
  // perdidas. Como la policy, sólo para el `ADMIN` de su sede.
  const usagePath = /^\/api\/clinics\/([^/]+)\/booking-usage$/.exec(
    url.pathname,
  );
  if (request.method === "GET" && usagePath) {
    requests.push({ path: url.pathname, email: sessionEmail ?? "" });
    if (!sessionEmail) {
      return sendJson(response, 401, { message: SESSION_EXPIRED_MESSAGE });
    }
    if (decodeURIComponent(usagePath[1]) !== `clinic-${sessionEmail}`) {
      return sendJson(response, 404, {
        message: "No encontramos lo que buscas.",
      });
    }
    if (isClinicDoctorOnly(sessionEmail)) {
      return sendJson(response, 403, {
        message: "No tienes permiso para hacer esto.",
      });
    }
    const atCap = reachedCap(sessionEmail);
    if (sessionEmail.includes("clinica")) {
      return sendJson(response, 200, {
        plan: "CLINICA",
        monthlyCap: 600,
        month: "2026-12",
        renewsOn: "2027-01-01",
        bookedThisMonth: 8,
        missedThisMonth: 0,
        nextPlan: { plan: "RED", monthlyCap: null },
        patientContact: phoneByClinic.get(`clinic-${sessionEmail}`) ?? null,
      });
    }
    return sendJson(response, 200, {
      plan: "FREE",
      monthlyCap: 10,
      month: "2026-12",
      renewsOn: "2027-01-01",
      bookedThisMonth: atCap ? 10 : 8,
      missedThisMonth: atCap ? 3 : 0,
      nextPlan: { plan: "CONSULTORIO", monthlyCap: 150 },
      patientContact: phoneByClinic.get(`clinic-${sessionEmail}`) ?? null,
    });
  }

  // El link de autogestión: `POST` con el token en el cuerpo.
  const managePath =
    /^\/api\/booking\/manage(\/cancel|\/slots|\/has-slots|\/reschedule)?$/.exec(
      url.pathname,
    );
  if (request.method === "POST" && managePath) {
    const body = await readBody(request);
    // Como la regla de WAF: sin la IP del navegador, 400.
    const ip = request.headers["x-real-ip"];
    if (!ip) {
      return sendJson(response, 400, { message: "La solicitud no es válida." });
    }
    const appointment = managedByToken.get(body.token);
    if (!appointment || appointment.plan === "FREE") {
      return sendJson(response, 404, {
        message: "Este enlace ya no está disponible.",
        code: "NOT_FOUND",
      });
    }
    const route = managePath[1] ?? "";
    appointment.ipByRoute[route || "/"] = ip;
    const conflict = (code, message) =>
      sendJson(response, 409, { message, code });
    if (route === "") return sendJson(response, 200, managedView(appointment));

    if (route === "/cancel") {
      if (!CANCELLATION_REASONS.includes(body.reason)) {
        return sendJson(response, 400, {
          message: "Indica el motivo de la cancelación.",
        });
      }
      if (!isActiveAppointment(appointment)) {
        return conflict("APPOINTMENT_CHANGED", APPOINTMENT_CHANGED);
      }
      if (hoursUntil(appointment.date, appointment.time) < 12) {
        return conflict("CANCEL_NOT_ALLOWED", LESS_THAN_NOTICE);
      }
      appointment.status = "CANCELLED";
      return sendJson(response, 200, managedView(appointment));
    }

    if (!isActiveAppointment(appointment)) {
      return conflict("APPOINTMENT_CHANGED", APPOINTMENT_CHANGED);
    }
    const block = rescheduleBlockOf(appointment);
    if (block) {
      return conflict(
        "RESCHEDULE_NOT_ALLOWED",
        block === "DEADLINE" ? LESS_THAN_NOTICE : ALREADY_RESCHEDULED,
      );
    }

    if (route === "/has-slots") {
      return sendJson(response, 200, { hasSlots: !appointment.noSlots });
    }

    if (route === "/slots") {
      const days = {};
      for (let date = body.from; date <= body.to; date = addDaysTo(date, 1)) {
        days[date] = appointment.noSlots
          ? []
          : MANAGE_SLOT_TIMES.filter(
              (time) =>
                !(date === appointment.date && time === appointment.time) &&
                hoursUntil(date, time) >= 12,
            );
      }
      return sendJson(response, 200, { durationMinutes: 30, days });
    }

    // Reprogramar.
    const [date, time] = String(body.scheduledAt ?? "").split("T");
    if (appointment.takenSlots.includes(body.scheduledAt)) {
      const day = new Intl.DateTimeFormat("es", {
        weekday: "long",
        day: "numeric",
        month: "long",
        timeZone: "America/Lima",
      })
        .format(limaInstant(date, time))
        .replace(",", "");
      return conflict(
        "SLOT_TAKEN",
        `Otro paciente acaba de tomar el horario del ${day}, ${time}. Elige otro.`,
      );
    }
    appointment.date = date;
    appointment.time = time;
    appointment.rescheduleCount += 1;
    return sendJson(response, 200, managedView(appointment));
  }

  // El portal de reservas (docs/features/portal-reservas-serverless/plan.md).
  // El id de la sede elige el caso: `cerrada-*` tiene el link cerrado,
  // `tope-*` lo cierra al reservar y `sinmedicos-*` no tiene médicos. Los
  // pedidos se registran con la sede en lugar del correo.
  const bookingPath =
    /^\/api\/booking\/(?:clinics\/([^/]+)(\/status|\/missed-bookings|\/doctors\/([^/]+)\/slots)?|appointments)$/.exec(
      url.pathname,
    );
  if (bookingPath) {
    const body =
      request.method === "POST" ? await readBody(request) : undefined;
    // Los ids de la sede del onboarding llevan el correo, y la página del
    // paciente no decodifica el segmento (con ULID no hace falta): llega
    // codificado dos veces. Para quien lo codifica una sola vez, como el
    // panel, la segunda decodificación no cambia nada: el id ya no lleva `%`.
    const clinicId = decodeURIComponent(
      decodeURIComponent(bookingPath[1] ?? body?.clinicId ?? ""),
    );
    const route = bookingPath[2] ?? (bookingPath[1] ? "" : "/appointments");
    requests.push({
      path: url.pathname,
      email: clinicId,
      method: request.method,
      body,
    });
    // La sede del onboarding (`clinic-<correo>`): su dueño aparece en el link
    // si tiene especialidad y horario, como en backend-infra, y el link está
    // cerrado si el correo dice `tope`.
    const ownerEmail = clinicId.startsWith("clinic-")
      ? clinicId.slice("clinic-".length)
      : null;
    const isClosed =
      clinicId.startsWith("cerrada-") ||
      closedBookingClinics.has(clinicId) ||
      Boolean(ownerEmail && reachedCap(ownerEmail));

    if (request.method === "GET" && route === "") {
      return sendJson(response, 200, {
        clinic: {
          id: clinicId,
          name: "Sede Miraflores",
          address: "Av. Larco 123",
        },
        doctors: ownerEmail
          ? (scheduleByEmail.get(ownerEmail) ?? []).length > 0 &&
            (specialtiesByEmail.get(ownerEmail) ?? []).length > 0
            ? [
                {
                  id: `user-${ownerEmail}`,
                  displayName: "Dra. Dueña",
                  specialties: ["Pediatría"],
                },
              ]
            : []
          : clinicId.startsWith("sinmedicos-")
            ? []
            : BOOKING_DOCTORS,
      });
    }
    if (request.method === "GET" && route === "/status") {
      return sendJson(response, 200, {
        isAcceptingBookings: !isClosed,
        // La sede del onboarding, el número que guardó su administrador.
        patientContact: isClosed
          ? (phoneByClinic.get(clinicId) ??
            (ownerEmail ? null : BOOKING_PATIENT_CONTACT))
          : null,
      });
    }
    if (request.method === "GET" && route.endsWith("/slots")) {
      // Todos los días del rango con 09:00 y 10:00: el 09:30 no se ofrece.
      const days = {};
      const from = url.searchParams.get("from") ?? "";
      const to = url.searchParams.get("to") ?? "";
      if (
        !/^\d{4}-\d{2}-\d{2}$/.test(from) ||
        !/^\d{4}-\d{2}-\d{2}$/.test(to)
      ) {
        return sendJson(response, 400, { message: "El rango no es válido." });
      }
      for (
        let day = new Date(`${from}T12:00:00Z`);
        day.toISOString().slice(0, 10) <= to;
        day.setUTCDate(day.getUTCDate() + 1)
      ) {
        days[day.toISOString().slice(0, 10)] = ["09:00", "10:00"];
      }
      return sendJson(response, 200, { durationMinutes: 30, days });
    }
    if (request.method === "POST" && route === "/missed-bookings") {
      response.writeHead(204);
      return response.end();
    }
    if (request.method === "POST" && route === "/appointments") {
      if (body?.patient?.name === REJECTED_PATIENT_NAME) {
        return sendJson(response, 400, { message: REJECTED_PATIENT_MESSAGE });
      }
      if (clinicId.startsWith("tope-") || isClosed) {
        closedBookingClinics.add(clinicId);
        return sendJson(response, 409, {
          message:
            "Este consultorio no está recibiendo reservas en línea por ahora",
          code: "BOOKING_CLOSED",
        });
      }
      return sendJson(response, 201, { message: "Cita creada con éxito" });
    }
  }

  return sendJson(response, 404, { message: "Not found" });
});

server.listen(port, "127.0.0.1");
