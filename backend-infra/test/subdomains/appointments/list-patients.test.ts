import assert from "node:assert/strict";
import { test } from "node:test";
import type { ULID } from "ulid";
import { ListPatientsUseCase } from "../../../src/subdomains/appointments/application/list-patients.usecase";
import type { PatientScopeRequest } from "../../../src/subdomains/appointments/application/patient-scope";
import type { AppointmentStatus } from "../../../src/subdomains/appointments/domain/appointment.entity";
import type { AccountPlan } from "../../../src/subdomains/appointments/domain/monthly-cap";
import type {
  IPatientRecords,
  PatientAppointment,
  PatientSummary,
} from "../../../src/subdomains/appointments/domain/repository/patient-records.repository";
import {
  handleListPatients,
  handleSearchPatients,
} from "../../../src/subdomains/appointments/handlers/list-patients.http";

const ACCOUNT = "01M6MSQWFCK15Q3X04AQEQ0SA1";
const OTHER_ACCOUNT = "01M6MSQWFCK15Q3X04AQEQ0SA2";
const ORGANIZATION = "01M6MSQWFCK15Q3X04AQEQ0SB1";
const OTHER_ORGANIZATION = "01M6MSQWFCK15Q3X04AQEQ0SB2";
const MIRAFLORES = "01M6MSQWFCK15Q3X04AQEQ0SC1";
const SURCO = "01M6MSQWFCK15Q3X04AQEQ0SC2";
const NOW = new Date("2026-12-20T15:00:00.000Z");

// Los ids en orden de creación: 1 es la ficha más antigua.
const patientId = (n: number) =>
  `01M6MSQWFCK15Q3X04AQEQ${String(n).padStart(4, "0")}` as ULID;

const summary = (
  n: number,
  fields: Partial<PatientSummary> = {},
): PatientSummary => ({
  id: patientId(n),
  name: `Paciente${n}`,
  lastName: "Torres",
  email: `p${n}@example.com`,
  phone: `+51 987 654 ${String(n).padStart(3, "0")}`,
  documentType: "DNI",
  documentNumber: `4000${String(n).padStart(4, "0")}`,
  birthDate: "1990-05-04",
  ...fields,
});

interface SeededAppointment {
  patient: number;
  clinicId: ULID;
  organizationId?: ULID;
  status?: AppointmentStatus;
  scheduledAt?: string;
}

class FakePatientRecords implements IPatientRecords {
  readonly reads: ULID[] = [];

  constructor(
    // Las fichas de la cuenta que pide la prueba.
    readonly patients: PatientSummary[],
    readonly appointments: SeededAppointment[],
    readonly accountId = ACCOUNT,
  ) {}

  async *accountPatients(accountId: ULID, before?: ULID) {
    if (accountId !== this.accountId) return;
    const newestFirst = [...this.patients].sort((a, b) =>
      a.id < b.id ? 1 : -1,
    );
    for (const patient of newestFirst) {
      if (!before || patient.id < before) yield patient;
    }
  }

  async findPatient() {
    return undefined;
  }

  async updatePatient() {
    return false;
  }

  async findAppointmentsOf(id: ULID): Promise<PatientAppointment[]> {
    this.reads.push(id);
    return this.appointments
      .filter(({ patient }) => patientId(patient) === id)
      .map((appointment, index) => ({
        id: `01M6MSQWFCK15Q3X04AQEQ${String(index).padStart(4, "0")}`,
        clinicId: appointment.clinicId,
        doctorUserId: "01M6MSQWFCK15Q3X04AQEQ0SD1",
        specialty: "Pediatría",
        durationMinutes: 30,
        organizationId: appointment.organizationId ?? ORGANIZATION,
        status: appointment.status ?? "PENDING",
        scheduledAt: new Date(
          appointment.scheduledAt ?? "2026-12-28T15:00:00.000Z",
        ),
      }));
  }
}

const setup = ({
  patients = [summary(1), summary(2), summary(3)],
  appointments = [
    { patient: 1, clinicId: MIRAFLORES },
    { patient: 2, clinicId: MIRAFLORES },
    { patient: 3, clinicId: SURCO },
  ] as SeededAppointment[],
  plan = "CONSULTORIO" as AccountPlan | null,
  records = undefined as FakePatientRecords | undefined,
} = {}) =>
  new ListPatientsUseCase(
    { findPlan: async () => plan ?? undefined },
    {
      findClinic: async (clinicId) =>
        [MIRAFLORES, SURCO].includes(clinicId)
          ? {
              id: clinicId,
              name: "Sede",
              address: "Av. Larco 123",
              accountId: ACCOUNT,
              organizationId: ORGANIZATION,
              patientContact: null,
            }
          : undefined,
    },
    {
      findClinicIds: async (accountId, organizationId) =>
        accountId === ACCOUNT && organizationId === ORGANIZATION
          ? [MIRAFLORES, SURCO]
          : [],
    },
    records ?? new FakePatientRecords(patients, appointments),
    () => NOW,
  );

const clinic: PatientScopeRequest = { kind: "CLINIC", clinicId: MIRAFLORES };
const organization: PatientScopeRequest = {
  kind: "ORGANIZATION",
  organizationId: ORGANIZATION,
};
const idsOf = (result: Awaited<ReturnType<ListPatientsUseCase["execute"]>>) =>
  result.kind === "found" ? result.patients.map(({ id }) => id) : result.kind;

test("un miembro de la sede, con cualquier rol, ve a los pacientes que tienen una cita en ella, de la ficha más nueva a la más antigua, por páginas", async () => {
  const useCase = setup({
    patients: [summary(1), summary(2), summary(3), summary(4)],
    appointments: [1, 2, 3, 4].map((patient) => ({
      patient,
      clinicId: MIRAFLORES,
    })),
  });

  const first = await useCase.execute({
    accountId: ACCOUNT,
    scope: clinic,
    limit: 3,
  });
  assert.deepEqual(idsOf(first), [patientId(4), patientId(3), patientId(2)]);
  assert.equal(first.kind === "found" && first.hasMore, true);
  const nextFrom = first.kind === "found" ? first.nextFrom : null;
  assert.equal(nextFrom, patientId(2));

  const second = await useCase.execute({
    accountId: ACCOUNT,
    scope: clinic,
    limit: 3,
    from: nextFrom ?? undefined,
  });
  assert.deepEqual(idsOf(second), [patientId(1)]);
  assert.equal(second.kind === "found" && second.hasMore, false);
  assert.equal(second.kind === "found" && second.nextFrom, null);
});

test("sin citas en la sede, el paciente no está en su lista", async () => {
  const result = await setup().execute({
    accountId: ACCOUNT,
    scope: clinic,
    limit: 20,
  });

  // El 3 sólo tiene citas en Surco.
  assert.deepEqual(idsOf(result), [patientId(2), patientId(1)]);
});

test("un miembro de la organización ve a los pacientes con una cita en cualquiera de sus sedes", async () => {
  const result = await setup().execute({
    accountId: ACCOUNT,
    scope: organization,
    limit: 20,
  });

  assert.deepEqual(idsOf(result), [patientId(3), patientId(2), patientId(1)]);
});

test("con un médico y una sede, la primera página sólo lee las citas de los pacientes que muestra", async () => {
  const patients = Array.from({ length: 30 }, (_, n) => summary(n + 1));
  const records = new FakePatientRecords(
    patients,
    patients.map((_, n) => ({ patient: n + 1, clinicId: MIRAFLORES })),
  );

  await setup({ records }).execute({
    accountId: ACCOUNT,
    scope: clinic,
    limit: 5,
  });

  // Cinco de la página y uno para saber si hay más.
  assert.equal(records.reads.length, 6);
});

test("las métricas de la lista y de la ficha cuentan sólo las citas de la organización", async () => {
  const result = await setup({
    patients: [summary(1)],
    appointments: [
      // En la organización: una pasada atendida, una pasada sin venir y una
      // próxima.
      {
        patient: 1,
        clinicId: MIRAFLORES,
        status: "COMPLETED",
        scheduledAt: "2026-10-02T14:00:00.000Z",
      },
      {
        patient: 1,
        clinicId: MIRAFLORES,
        status: "NO_SHOW",
        scheduledAt: "2026-11-02T14:00:00.000Z",
      },
      {
        patient: 1,
        clinicId: MIRAFLORES,
        scheduledAt: "2026-12-28T15:00:00.000Z",
      },
      // En otra organización de la cuenta: no cuenta.
      {
        patient: 1,
        clinicId: "01M6MSQWFCK15Q3X04AQEQ0SC9",
        organizationId: OTHER_ORGANIZATION,
        status: "COMPLETED",
        scheduledAt: "2026-12-01T14:00:00.000Z",
      },
    ],
  }).execute({ accountId: ACCOUNT, scope: clinic, limit: 20 });

  assert.equal(result.kind, "found");
  const [patient] = result.kind === "found" ? result.patients : [];
  assert.deepEqual(
    {
      totalAppointments: patient.totalAppointments,
      completedCount: patient.completedCount,
      noShowCount: patient.noShowCount,
      firstVisitAt: patient.firstVisitAt,
      lastVisitAt: patient.lastVisitAt,
      nextAppointmentAt: patient.nextAppointmentAt,
    },
    {
      totalAppointments: 3,
      completedCount: 1,
      noShowCount: 1,
      firstVisitAt: "2026-10-02T14:00:00.000Z",
      lastVisitAt: "2026-10-02T14:00:00.000Z",
      nextAppointmentAt: "2026-12-28T15:00:00.000Z",
    },
  );
  assert.equal("accountId" in patient, false);
});

test("la búsqueda encuentra por nombre, apellido o documento sin importar tildes ni mayúsculas, y por los dígitos del teléfono o del documento", async () => {
  const useCase = setup({
    patients: [
      summary(1, {
        name: "Lucía",
        lastName: "Ñúñez",
        documentNumber: "12345678",
      }),
      summary(2, {
        name: "Pedro",
        lastName: "Rojas",
        phone: "+51 911 222 333",
      }),
      summary(3, {
        name: "Ana",
        lastName: "Luciano",
        documentNumber: "87654321",
      }),
    ],
    appointments: [1, 2, 3].map((patient) => ({
      patient,
      clinicId: MIRAFLORES,
    })),
  });
  const search = async (term: string) =>
    idsOf(
      await useCase.execute({
        accountId: ACCOUNT,
        scope: clinic,
        limit: 20,
        search: term,
      }),
    );

  assert.deepEqual(await search("LUCIA nunez"), [patientId(1)]);
  assert.deepEqual(await search("luci"), [patientId(3), patientId(1)]);
  assert.deepEqual(await search("ana 8765"), [patientId(3)]);
  assert.deepEqual(await search("911-222"), [patientId(2)]);
  assert.deepEqual(await search("12345"), [patientId(1)]);
  assert.deepEqual(await search("rojas 333"), [patientId(2)]);
  assert.deepEqual(await search("nadie"), []);
  // Signos sueltos no son una palabra vacía que coincide con todo.
  assert.deepEqual(await search("^^"), []);
  assert.deepEqual(await search("\u0301\u0301"), []);
});

test("en Gratis, todas las rutas responden 402", async () => {
  // Gratis, o sin suscripción.
  for (const plan of ["FREE", null] as const) {
    const result = await setup({ plan }).execute({
      accountId: ACCOUNT,
      scope: clinic,
      limit: 20,
    });
    assert.equal(result.kind, "not-in-plan", String(plan));
  }

  const response = await handleListPatients(eventFor(), {
    authorizeRequest: authorized,
    listPatients: setup({ plan: "FREE" }),
    resourceType: "CLINIC",
  });
  assert.equal(response.statusCode, 402);
  assert.deepEqual(JSON.parse(response.body), {
    message: "Tu plan no incluye la ficha del paciente.",
  });
});

test("una sede de otra cuenta no tiene pacientes para este pedido: 404", async () => {
  const result = await setup().execute({
    accountId: OTHER_ACCOUNT,
    scope: clinic,
    limit: 20,
  });

  assert.equal(result.kind, "not-found");
});

const authorized = {
  execute: async () => ({
    kind: "authorized" as const,
    user: { id: "01M6MSQWFCK15Q3X04AQEQ0SU1" },
    membership: {
      resourceId: MIRAFLORES,
      resourceType: "CLINIC" as const,
      accountId: ACCOUNT,
      role: "USER" as const,
    },
  }),
} as never;

function eventFor(
  fields: {
    body?: string;
    query?: Record<string, string>;
    resourceId?: string;
  } = {},
) {
  return {
    body: fields.body ?? null,
    headers: {},
    pathParameters: { resourceId: fields.resourceId ?? MIRAFLORES },
    queryStringParameters: fields.query ?? null,
    requestContext: { authorizer: { claims: { sub: "cognito-sub" } } },
  };
}

test("la lista responde las fichas con su página por la consulta, y la búsqueda con el término en el cuerpo", async () => {
  const list = await handleListPatients(eventFor({ query: { limit: "1" } }), {
    authorizeRequest: authorized,
    listPatients: setup(),
    resourceType: "CLINIC",
  });
  assert.equal(list.statusCode, 200);
  assert.deepEqual(
    (({ data, ...page }) => ({
      ids: data.map(({ id }: { id: string }) => id),
      ...page,
    }))(JSON.parse(list.body)),
    { ids: [patientId(2)], hasMore: true, nextFrom: patientId(2) },
  );

  const search = await handleSearchPatients(
    eventFor({
      body: JSON.stringify({ search: "paciente3" }),
      resourceId: ORGANIZATION,
    }),
    {
      authorizeRequest: authorized,
      listPatients: setup(),
      resourceType: "ORGANIZATION",
    },
  );
  assert.equal(search.statusCode, 200);
  assert.deepEqual(
    JSON.parse(search.body).data.map(({ id }: { id: string }) => id),
    [patientId(3)],
  );
});

test("un término de menos de 2 o más de 80 caracteres responde 400", async () => {
  const cases = [
    [{ search: " a " }, "Escribe al menos 2 letras o números"],
    [{ search: "a".repeat(81) }, "La búsqueda admite hasta 80 caracteres"],
    [{}, "Escribe al menos 2 letras o números"],
    // 81 letras entre espacios: los espacios no cuentan.
    [
      { search: `a ${"b ".repeat(80)}` },
      "La búsqueda admite hasta 80 caracteres",
    ],
  ] as const;
  for (const [body, message] of cases) {
    const response = await handleSearchPatients(
      eventFor({ body: JSON.stringify(body) }),
      {
        authorizeRequest: authorized,
        listPatients: setup(),
        resourceType: "CLINIC",
      },
    );
    assert.equal(response.statusCode, 400, message);
    assert.deepEqual(JSON.parse(response.body), { message });
  }
});

test("un límite fuera de 1 a 100 o una página que no es un id responde 400", async () => {
  const queries: Record<string, string>[] = [
    { limit: "0" },
    { limit: "101" },
    { from: "nada" },
  ];
  for (const query of queries) {
    const response = await handleListPatients(eventFor({ query }), {
      authorizeRequest: authorized,
      listPatients: setup(),
      resourceType: "CLINIC",
    });
    assert.equal(response.statusCode, 400, JSON.stringify(query));
  }
});

test("sin membership en el recurso, 404", async () => {
  const response = await handleListPatients(eventFor(), {
    authorizeRequest: {
      execute: async () => ({ kind: "resource-not-found" as const }),
    } as never,
    listPatients: setup(),
    resourceType: "CLINIC",
  });

  assert.equal(response.statusCode, 404);
  assert.deepEqual(JSON.parse(response.body), {
    message: "No encontramos lo que buscas.",
  });
});

test("sin cuerpo, la búsqueda responde 400 con el mensaje en español", async () => {
  const response = await handleSearchPatients(eventFor({ body: undefined }), {
    authorizeRequest: authorized,
    listPatients: setup(),
    resourceType: "CLINIC",
  });

  assert.equal(response.statusCode, 400);
  assert.deepEqual(JSON.parse(response.body), {
    message: "Escribe al menos 2 letras o números",
  });
});

test("la página pedida vale también en minúsculas", async () => {
  const response = await handleListPatients(
    eventFor({ query: { limit: "1", from: patientId(2).toLowerCase() } }),
    {
      authorizeRequest: authorized,
      listPatients: setup(),
      resourceType: "CLINIC",
    },
  );

  assert.deepEqual(
    JSON.parse(response.body).data.map(({ id }: { id: string }) => id),
    [patientId(1)],
  );
});

test("un pedido tiene un tope de lectura: la página sale como esté, con más para seguir desde la última revisada, y siguiendo se llega a todas", async () => {
  // 600 fichas en la cuenta y sólo la más antigua es de la sede.
  const patients = Array.from({ length: 600 }, (_, n) => summary(n + 1));
  const records = new FakePatientRecords(patients, [
    { patient: 1, clinicId: MIRAFLORES },
    ...patients.slice(1).map((_, n) => ({ patient: n + 2, clinicId: SURCO })),
  ]);
  const useCase = setup({ records });

  const first = await useCase.execute({
    accountId: ACCOUNT,
    scope: clinic,
    limit: 20,
  });
  assert.deepEqual(idsOf(first), []);
  assert.equal(first.kind === "found" && first.hasMore, true);
  // 200 lecturas de citas, más como mucho una tanda en curso.
  assert.ok(records.reads.length <= 200 + 25, String(records.reads.length));

  const found: ULID[] = [];
  let from = first.kind === "found" ? first.nextFrom : null;
  for (let pages = 0; from && pages < 10; pages += 1) {
    const next = await useCase.execute({
      accountId: ACCOUNT,
      scope: clinic,
      limit: 20,
      from,
    });
    assert.equal(next.kind, "found");
    if (next.kind !== "found") break;
    found.push(...next.patients.map(({ id }) => id));
    from = next.hasMore ? next.nextFrom : null;
  }
  assert.deepEqual(found, [patientId(1)]);
  // Ninguna ficha se revisó dos veces.
  assert.equal(new Set(records.reads).size, records.reads.length);
});

test("recorriendo todas las páginas salen exactamente los pacientes del alcance, en orden y sin repetir, con y sin búsqueda", async () => {
  // 60 fichas: sólo las pares tienen cita en la sede; las de nombre «Ana»
  // son las múltiplos de 3.
  const patients = Array.from({ length: 60 }, (_, n) =>
    summary(n + 1, { name: (n + 1) % 3 === 0 ? "Ana" : `Paciente${n + 1}` }),
  );
  const records = new FakePatientRecords(
    patients,
    patients.map((_, n) => ({
      patient: n + 1,
      clinicId: (n + 1) % 2 === 0 ? MIRAFLORES : SURCO,
    })),
  );
  const useCase = setup({ records });
  const walk = async (search?: string) => {
    const ids: ULID[] = [];
    let from: ULID | undefined;
    for (let pages = 0; pages < 20; pages += 1) {
      const result = await useCase.execute({
        accountId: ACCOUNT,
        scope: clinic,
        limit: 7,
        from,
        search,
      });
      if (result.kind !== "found") throw new Error(result.kind);
      ids.push(...result.patients.map(({ id }) => id));
      if (!result.hasMore || !result.nextFrom) return ids;
      from = result.nextFrom;
    }
    throw new Error("demasiadas páginas");
  };
  const expected = (keep: (n: number) => boolean) =>
    Array.from({ length: 60 }, (_, n) => 60 - n)
      .filter(keep)
      .map(patientId);

  assert.deepEqual(
    await walk(),
    expected((n) => n % 2 === 0),
  );
  assert.deepEqual(
    await walk("ana"),
    expected((n) => n % 2 === 0 && n % 3 === 0),
  );
});

test("una organización sin sedes responde una lista vacía sin leer fichas", async () => {
  const records = new FakePatientRecords(
    [summary(1)],
    [{ patient: 1, clinicId: MIRAFLORES }],
  );

  const result = await setup({ records }).execute({
    accountId: ACCOUNT,
    scope: {
      kind: "ORGANIZATION",
      organizationId: "01M6MSQWFCK15Q3X04AQEQ0SB9",
    },
    limit: 20,
  });

  assert.deepEqual(idsOf(result), []);
  assert.equal(records.reads.length, 0);
});
