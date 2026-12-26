import assert from "node:assert/strict";
import { test } from "node:test";
import type { ULID } from "ulid";
import { ListClinicUsersUseCase } from "../../../src/subdomains/organizations/application/list-clinic-users.usecase";
import { ListOrganizationUsersUseCase } from "../../../src/subdomains/organizations/application/list-organization-users.usecase";
import type {
  IOrganizationMembers,
  Member,
  Person,
} from "../../../src/subdomains/organizations/domain/repository/organization-members.repository";
import {
  handleListClinicUsers,
  handleListOrganizationUsers,
} from "../../../src/subdomains/organizations/handlers/organization-users.http";

const ACCOUNT = "01M6MSQWFCK15Q3X04AQEQ0SA1";
const OTHER_ACCOUNT = "01M6MSQWFCK15Q3X04AQEQ0SA2";
const ORGANIZATION = "01M6MSQWFCK15Q3X04AQEQ0SB1";
const MIRAFLORES = "01M6MSQWFCK15Q3X04AQEQ0SC1";
const SURCO = "01M6MSQWFCK15Q3X04AQEQ0SC2";
const OWNER = "01M6MSQWFCK15Q3X04AQEQ0U01";
const DOCTOR = "01M6MSQWFCK15Q3X04AQEQ0U02";
const RECEPTION = "01M6MSQWFCK15Q3X04AQEQ0U03";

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
  }
});

function eventFor() {
  return {
    body: null,
    headers: {},
    pathParameters: { resourceId: ORGANIZATION },
    requestContext: { authorizer: { claims: { sub: "cognito-sub" } } },
  };
}
