import assert from "node:assert/strict";
import { test } from "node:test";
import type { ULID } from "ulid";
import { ListClinicUsersUseCase } from "../../../src/subdomains/organizations/application/list-clinic-users.usecase";
import { ListOrganizationUsersUseCase } from "../../../src/subdomains/organizations/application/list-organization-users.usecase";
import { LookupOrganizationUserUseCase } from "../../../src/subdomains/organizations/application/lookup-organization-user.usecase";
import type {
  IOrganizationMembers,
  Member,
  Person,
} from "../../../src/subdomains/organizations/domain/repository/organization-members.repository";
import {
  handleListClinicUsers,
  handleListOrganizationUsers,
  handleLookupOrganizationUser,
} from "../../../src/subdomains/organizations/handlers/organization-users.http";

const ACCOUNT = "01M6MSQWFCK15Q3X04AQEQ0SA1";
const OTHER_ACCOUNT = "01M6MSQWFCK15Q3X04AQEQ0SA2";
const ORGANIZATION = "01M6MSQWFCK15Q3X04AQEQ0SB1";
const MIRAFLORES = "01M6MSQWFCK15Q3X04AQEQ0SC1";
const SURCO = "01M6MSQWFCK15Q3X04AQEQ0SC2";
const OWNER = "01M6MSQWFCK15Q3X04AQEQ0U01";
const DOCTOR = "01M6MSQWFCK15Q3X04AQEQ0U02";
const RECEPTION = "01M6MSQWFCK15Q3X04AQEQ0U03";
// Una sede de otra organización de la misma cuenta.
const OTHER_ORGANIZATION_CLINIC = "01M6MSQWFCK15Q3X04AQEQ0SC9";
const NOW = new Date("2026-12-20T15:00:00.000Z");

const person = (id: ULID, fields: Partial<Person> = {}): Person => ({
  id,
  accountId: ACCOUNT,
  email: `${id.slice(-3).toLowerCase()}@clinica.pe`,
  name: `Nombre${id.slice(-1)}`,
  lastName: "Rojas",
  phone: "+51987654321",
  passwordPending: false,
  ...fields,
});

const member = (
  userId: ULID,
  resourceId: ULID,
  role: Member["role"],
  specialties: string[] = [],
): Member => ({
  userId,
  resourceId,
  resourceType: resourceId === ORGANIZATION ? "ORGANIZATION" : "CLINIC",
  role,
  specialties,
});

// El dueño administra la organización y atiende en Miraflores; el médico
// invitado atiende en las dos sedes; la recepcionista, invitada y sin
// contraseña, está en Miraflores.
const MEMBERS = [
  member(OWNER, ORGANIZATION, "ADMIN"),
  member(OWNER, MIRAFLORES, "DOCTOR", ["Pediatría"]),
  member(DOCTOR, MIRAFLORES, "DOCTOR", ["Cardiología", "Medicina general"]),
  member(DOCTOR, SURCO, "DOCTOR", ["Cardiología"]),
  member(RECEPTION, MIRAFLORES, "USER"),
  member(DOCTOR, OTHER_ORGANIZATION_CLINIC, "DOCTOR", ["Cardiología"]),
];
const PEOPLE = [
  person(OWNER),
  person(DOCTOR),
  person(RECEPTION, { passwordPending: true }),
];

class FakeMembers implements IOrganizationMembers {
  async membersOf({ id }: { id: ULID }) {
    return MEMBERS.filter(({ resourceId }) => resourceId === id);
  }
  async findPeople(userIds: readonly ULID[]) {
    return PEOPLE.filter(({ id }) => userIds.includes(id));
  }
  async findPersonByEmail(email: string) {
    return [
      ...PEOPLE,
      person(OTHER_ACCOUNT, { accountId: OTHER_ACCOUNT }),
    ].find((candidate) => candidate.email === email);
  }
  async membershipsOf(userId: ULID) {
    return MEMBERS.filter((candidate) => candidate.userId === userId);
  }
}

const directory = {
  findClinicIds: async (organizationId: ULID) =>
    organizationId === ORGANIZATION ? [MIRAFLORES, SURCO] : [],
  findClinics: async (ids: ULID[]) =>
    ids.map((id) => ({
      id,
      name: id === MIRAFLORES ? "Sede Miraflores" : "Sede Surco",
      address: "Av. Larco 123",
      organizationId: ORGANIZATION,
    })),
};

const lookup = () =>
  new LookupOrganizationUserUseCase(
    directory,
    new FakeMembers(),
    { findOwnerUserId: async () => OWNER },
    {
      countPending: async (clinicId, doctorUserId, from) => {
        assert.deepEqual(from, NOW);
        return clinicId === SURCO && doctorUserId === DOCTOR ? 2 : 0;
      },
    },
    () => NOW,
  );

test("Un administrador ve los miembros de su sede, con el rol y las especialidades de cada médico", async () => {
  const users = await new ListClinicUsersUseCase(new FakeMembers()).execute(
    MIRAFLORES,
  );

  assert.deepEqual(
    users.map(({ userId, role, specialties }) => ({
      userId,
      role,
      specialties,
    })),
    [
      { userId: OWNER, role: "DOCTOR", specialties: ["Pediatría"] },
      {
        userId: DOCTOR,
        role: "DOCTOR",
        specialties: ["Cardiología", "Medicina general"],
      },
      { userId: RECEPTION, role: "USER", specialties: [] },
    ],
  );
  assert.deepEqual(users[2], {
    userId: RECEPTION,
    name: "Nombre3",
    lastName: "Rojas",
    email: "u03@clinica.pe",
    phone: "+51987654321",
    role: "USER",
    specialties: [],
  });
});

test("Un administrador de la organización ve a cada persona una vez, con todos sus accesos y si su invitación está pendiente", async () => {
  const users = await new ListOrganizationUsersUseCase(
    directory,
    new FakeMembers(),
  ).execute(ORGANIZATION);

  assert.deepEqual(
    users.map(({ email, invitationStatus, accesses }) => ({
      email,
      invitationStatus,
      accesses,
    })),
    [
      {
        email: "u01@clinica.pe",
        invitationStatus: null,
        accesses: [
          { clinicId: null, clinicName: null, role: "ADMIN" },
          {
            clinicId: MIRAFLORES,
            clinicName: "Sede Miraflores",
            role: "DOCTOR",
          },
        ],
      },
      {
        email: "u02@clinica.pe",
        invitationStatus: null,
        accesses: [
          {
            clinicId: MIRAFLORES,
            clinicName: "Sede Miraflores",
            role: "DOCTOR",
          },
          { clinicId: SURCO, clinicName: "Sede Surco", role: "DOCTOR" },
        ],
      },
      {
        email: "u03@clinica.pe",
        invitationStatus: "pending",
        accesses: [
          { clinicId: MIRAFLORES, clinicName: "Sede Miraflores", role: "USER" },
        ],
      },
    ],
  );
});

test("Buscar un correo de la cuenta trae sus datos, sus accesos y sus citas pendientes por sede; uno de otra cuenta, null. Las sedes de otra organización no aparecen", async () => {
  assert.deepEqual(
    await lookup().execute({
      accountId: ACCOUNT,
      organizationId: ORGANIZATION,
      email: "u02@clinica.pe",
    }),
    {
      name: "Nombre2",
      lastName: "Rojas",
      phone: "+51987654321",
      isAccountOwner: false,
      organizationRole: null,
      clinics: [
        {
          clinicId: MIRAFLORES,
          role: "DOCTOR",
          specialties: ["Cardiología", "Medicina general"],
          pendingAppointments: 0,
        },
        {
          clinicId: SURCO,
          role: "DOCTOR",
          specialties: ["Cardiología"],
          pendingAppointments: 2,
        },
      ],
    },
  );

  const owner = await lookup().execute({
    accountId: ACCOUNT,
    organizationId: ORGANIZATION,
    email: "u01@clinica.pe",
  });
  assert.equal(owner?.isAccountOwner, true);
  assert.equal(owner?.organizationRole, "ADMIN");

  for (const email of ["sa2@clinica.pe", "nadie@clinica.pe"]) {
    assert.equal(
      await lookup().execute({
        accountId: ACCOUNT,
        organizationId: ORGANIZATION,
        email,
      }),
      null,
      email,
    );
  }
});

test("Quien no es ADMIN recibe 403; una sede u organización de otra cuenta, 404", async () => {
  for (const [kind, status] of [
    ["role-forbidden", 403],
    ["resource-not-found", 404],
  ] as const) {
    const authorizeRequest = { execute: async () => ({ kind }) } as never;
    const listed = await handleListClinicUsers(eventFor(), {
      authorizeRequest,
      listClinicUsers: new ListClinicUsersUseCase(new FakeMembers()),
    });
    assert.equal(listed.statusCode, status, kind);
    const organizationListed = await handleListOrganizationUsers(eventFor(), {
      authorizeRequest,
      listOrganizationUsers: new ListOrganizationUsersUseCase(
        directory,
        new FakeMembers(),
      ),
    });
    assert.equal(organizationListed.statusCode, status, kind);
    const looked = await handleLookupOrganizationUser(
      eventFor(JSON.stringify({ email: "u02@clinica.pe" })),
      { authorizeRequest, lookupOrganizationUser: lookup() },
    );
    assert.equal(looked.statusCode, status, kind);
  }
});

test("buscar recorta y pasa el correo a minúsculas, lo valida antes de la sesión y responde la persona en user", async () => {
  let authorized = 0;
  const authorizeRequest = {
    execute: async () => {
      authorized += 1;
      return {
        kind: "authorized" as const,
        user: { id: OWNER },
        membership: {
          resourceId: ORGANIZATION,
          resourceType: "ORGANIZATION" as const,
          accountId: ACCOUNT,
          role: "ADMIN" as const,
        },
      };
    },
  } as never;

  const invalid = await handleLookupOrganizationUser(
    eventFor(JSON.stringify({ email: "no-es-correo" })),
    { authorizeRequest, lookupOrganizationUser: lookup() },
  );
  assert.equal(invalid.statusCode, 400);
  assert.deepEqual(JSON.parse(invalid.body), { message: "Correo inválido" });
  assert.equal(authorized, 0);

  const found = await handleLookupOrganizationUser(
    eventFor(JSON.stringify({ email: "  U02@Clinica.PE " })),
    { authorizeRequest, lookupOrganizationUser: lookup() },
  );
  assert.equal(found.statusCode, 200);
  assert.equal(found.headers?.["cache-control"], "no-store");
  assert.equal(JSON.parse(found.body).user.name, "Nombre2");
});

function eventFor(body: string | null = null) {
  return {
    body,
    headers: {},
    pathParameters: { resourceId: ORGANIZATION },
    requestContext: { authorizer: { claims: { sub: "cognito-sub" } } },
  };
}
