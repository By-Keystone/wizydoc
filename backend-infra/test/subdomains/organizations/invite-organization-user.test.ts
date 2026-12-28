import assert from "node:assert/strict";
import { test } from "node:test";
import type { ULID } from "ulid";
import {
  type InviteOrganizationUserBody,
  InviteOrganizationUserUseCase,
  inviteOrganizationUserBodySchema,
} from "../../../src/subdomains/organizations/application/invite-organization-user.usecase";
import { InviteeSteps } from "../../../src/subdomains/organizations/application/invitee-steps";
import type { InvitationEmail } from "../../../src/subdomains/organizations/application/ports/invitation-emails.port";
import type { Assignment } from "../../../src/subdomains/organizations/domain/repository/member-assignments.repository";
import type {
  Member,
  Person,
} from "../../../src/subdomains/organizations/domain/repository/organization-members.repository";
import { handleInviteOrganizationUser } from "../../../src/subdomains/organizations/handlers/invite-organization-user.http";

const ACCOUNT = "01M6MSQWFCK15Q3X04AQEQ0SA1";
const OTHER_ACCOUNT = "01M6MSQWFCK15Q3X04AQEQ0SA2";
const ORGANIZATION = "01M6MSQWFCK15Q3X04AQEQ0SB1";
const MIRAFLORES = "01M6MSQWFCK15Q3X04AQEQ0SC1";
const SURCO = "01M6MSQWFCK15Q3X04AQEQ0SC2";
const BARRANCO = "01M6MSQWFCK15Q3X04AQEQ0SC3";
const OWNER = "01M6MSQWFCK15Q3X04AQEQ0U01";
const ADMIN = "01M6MSQWFCK15Q3X04AQEQ0U02";
const EXISTING = "01M6MSQWFCK15Q3X04AQEQ0U03";
const NEW_ID = "01M6MSQWFCK15Q3X04AQEQ0U09";
const NOW = new Date("2026-12-20T15:00:00.000Z");
const CLINIC_NAMES: Record<string, string> = {
  [MIRAFLORES]: "Sede Miraflores",
  [SURCO]: "Sede Surco",
  [BARRANCO]: "Sede Barranco",
};

const person = (id: ULID, fields: Partial<Person> = {}): Person => ({
  id,
  accountId: ACCOUNT,
  email: `${id.slice(-3).toLowerCase()}@clinica.pe`,
  name: "Ana",
  lastName: "Rojas",
  phone: "+51987654321",
  passwordPending: false,
  ...fields,
});

const member = (
  userId: ULID,
  resourceId: ULID,
  role: Member["role"],
): Member => ({
  userId,
  resourceId,
  resourceType: resourceId === ORGANIZATION ? "ORGANIZATION" : "CLINIC",
  role,
  specialties: [],
});

const body = (
  fields: Partial<Record<keyof InviteOrganizationUserBody, unknown>> = {},
): InviteOrganizationUserBody =>
  inviteOrganizationUserBodySchema.parse({
    email: "rosa@clinica.pe",
    name: "Rosa",
    lastName: "Quispe",
    phone: "987654321",
    role: "ADMIN",
    ...fields,
  });

const setup = ({
  people = [person(OWNER), person(ADMIN)],
  memberships = [
    member(OWNER, ORGANIZATION, "ADMIN"),
    member(ADMIN, ORGANIZATION, "ADMIN"),
  ],
  pending = {} as Record<string, number>,
  clinicIds = [MIRAFLORES, SURCO, BARRANCO] as ULID[],
  saveResult = "saved" as "saved" | "conflict",
} = {}) => {
  const deletedIdentities: string[] = [];
  const saved: Assignment[] = [];
  const sentEmails: InvitationEmail[] = [];
  const identityCalls: string[] = [];
  const useCase = new InviteOrganizationUserUseCase(
    {
      findOrganizationNames: async (ids) =>
        ids.includes(ORGANIZATION)
          ? [{ id: ORGANIZATION, name: "Clínica Rojas" }]
          : [],
      findClinicIds: async () => clinicIds,
      findClinics: async (ids) =>
        ids.map((id) => ({
          id,
          name: CLINIC_NAMES[id] ?? "",
          address: "Av. Larco 123",
          organizationId: ORGANIZATION,
        })),
    },
    {
      findPersonByEmail: async (email) =>
        [
          ...people,
          person(OTHER_ACCOUNT, {
            accountId: OTHER_ACCOUNT,
            email: "otra@clinica.pe",
          }),
        ].find((candidate) => candidate.email === email),
      membershipsOf: async (userId) =>
        memberships.filter((candidate) => candidate.userId === userId),
    },
    { findOwnerUserId: async () => OWNER },
    {
      countPending: async (clinicId, _doctor, from) => {
        assert.deepEqual(from, NOW);
        return pending[clinicId] ?? 0;
      },
    },
    new InviteeSteps(
      {
        createWithoutPassword: async () => {
          identityCalls.push("create");
          return "sub-nuevo";
        },
        delete: async (sub) => {
          deletedIdentities.push(sub);
        },
        deleteStaleInvitee: async () => false,
      },
      {
        save: async (assignment) => {
          saved.push(assignment);
          return saveResult;
        },
      },
      { issue: async () => true, withdraw: async () => {} },
      {
        sendInvitation: async (email) => {
          sentEmails.push(email);
        },
      },
      () => NOW,
      () => NEW_ID,
    ),
    () => NOW,
  );
  const invite = (
    inviteBody: InviteOrganizationUserBody = body(),
    invitedBy: ULID = OWNER,
  ) =>
    useCase.execute({
      accountId: ACCOUNT,
      organizationId: ORGANIZATION,
      invitedBy,
      body: inviteBody,
    });
  return {
    useCase,
    invite,
    saved,
    sentEmails,
    identityCalls,
    deletedIdentities,
  };
};

test("Promover a administrador lo deja como médico de todas las sedes donde no está", async () => {
  const { invite, saved } = setup({
    people: [person(OWNER), person(EXISTING, { email: "rosa@clinica.pe" })],
    memberships: [
      member(OWNER, ORGANIZATION, "ADMIN"),
      member(EXISTING, ORGANIZATION, "USER"),
      // En Surco ya es recepcionista: ese acceso se queda como está.
      member(EXISTING, SURCO, "USER"),
    ],
  });

  assert.deepEqual(await invite(), {
    kind: "assigned",
    outcome: "updated",
    invitationSent: false,
    message: "Guardamos los cambios de Ana Rojas.",
  });
  assert.deepEqual(
    saved[0]?.changes.map(({ membership, previousRole }) => ({
      resourceId: membership.resourceId,
      role: membership.role,
      previousRole,
    })),
    [
      { resourceId: ORGANIZATION, role: "ADMIN", previousRole: "USER" },
      { resourceId: MIRAFLORES, role: "DOCTOR", previousRole: null },
      { resourceId: BARRANCO, role: "DOCTOR", previousRole: null },
    ],
  );
  assert.equal(saved[0]?.removals, undefined);
});

test("Bajarlo a USER quita las sedes donde no tiene citas pendientes y dice cuáles conserva", async () => {
  const { invite, saved } = setup({
    people: [person(OWNER), person(EXISTING, { email: "rosa@clinica.pe" })],
    memberships: [
      member(OWNER, ORGANIZATION, "ADMIN"),
      member(EXISTING, ORGANIZATION, "ADMIN"),
      member(EXISTING, MIRAFLORES, "DOCTOR"),
      member(EXISTING, SURCO, "DOCTOR"),
      member(EXISTING, BARRANCO, "DOCTOR"),
    ],
    pending: { [SURCO]: 1, [BARRANCO]: 3 },
  });

  assert.deepEqual(await invite(body({ role: "USER" })), {
    kind: "assigned",
    outcome: "updated",
    invitationSent: false,
    message:
      "Guardamos los cambios de Ana Rojas. Dejó de atender en Sede Miraflores. Sigue atendiendo en Sede Barranco (3 citas pendientes) y Sede Surco (1 cita pendiente).",
    stoppedAttending: [{ clinicId: MIRAFLORES, clinicName: "Sede Miraflores" }],
    stillAttending: [
      {
        clinicId: BARRANCO,
        clinicName: "Sede Barranco",
        pendingAppointments: 3,
      },
      { clinicId: SURCO, clinicName: "Sede Surco", pendingAppointments: 1 },
    ],
  });
  assert.deepEqual(saved[0]?.removals, [
    { userId: EXISTING, resourceId: MIRAFLORES, role: "DOCTOR" },
  ]);
  assert.deepEqual(saved[0]?.changes.length, 1);
});

test("Nadie cambia su propio rol ni el del dueño de la cuenta", async () => {
  const self = setup({
    people: [person(OWNER), person(ADMIN, { email: "rosa@clinica.pe" })],
  });
  assert.deepEqual(await self.invite(body({ role: "USER" }), ADMIN), {
    kind: "own-role",
  });

  const owner = setup({
    people: [person(OWNER, { email: "rosa@clinica.pe" }), person(ADMIN)],
  });
  assert.deepEqual(await owner.invite(body({ role: "USER" }), ADMIN), {
    kind: "owner-role",
  });
  assert.deepEqual([...self.saved, ...owner.saved], []);
  assert.deepEqual([...self.identityCalls, ...owner.identityCalls], []);

  // Subirlo sí: un ADMIN que creó su propia organización suma al dueño como
  // USER, y después lo puede pasar a ADMIN.
  const ownerAsUser = setup({
    people: [person(OWNER, { email: "rosa@clinica.pe" }), person(ADMIN)],
    memberships: [
      member(ADMIN, ORGANIZATION, "ADMIN"),
      member(OWNER, ORGANIZATION, "USER"),
    ],
  });
  assert.equal(
    (await ownerAsUser.invite(body({ role: "ADMIN" }), ADMIN)).kind,
    "assigned",
  );

  // Con el mismo rol no es cambiarlo.
  assert.equal(
    (await owner.invite(body({ role: "ADMIN" }), ADMIN)).kind,
    "assigned",
  );
});

test("invitar a la organización a alguien nuevo le da acceso a todas las sedes y le manda el link con el nombre de la organización", async () => {
  const { invite, saved, sentEmails } = setup();

  assert.deepEqual(await invite(), {
    kind: "assigned",
    outcome: "created",
    invitationSent: true,
    message: "Invitación enviada.",
  });
  assert.equal(saved[0]?.newInvitee?.id, NEW_ID);
  assert.equal(saved[0]?.changes.length, 4);
  assert.equal(sentEmails[0]?.resourceName, "Clínica Rojas");

  // Como recepcionista no se suma a las sedes.
  const reception = setup();
  await reception.invite(body({ role: "USER" }));
  assert.equal(reception.saved[0]?.changes.length, 1);

  // Quien ya tiene contraseña no recibe correo.
  const known = setup({
    people: [person(OWNER), person(EXISTING, { email: "rosa@clinica.pe" })],
  });
  assert.deepEqual(await known.invite(body({ role: "USER" })), {
    kind: "assigned",
    outcome: "created",
    invitationSent: false,
    message:
      "Listo. Ana Rojas ya tiene acceso a todas las sedes de Clínica Rojas.",
  });
});

test("invitar a la organización un correo de otra cuenta responde 422 y no crea nada", async () => {
  const { invite, saved, identityCalls } = setup();
  assert.deepEqual(await invite(body({ email: "otra@clinica.pe" })), {
    kind: "other-account",
  });
  assert.deepEqual(saved, []);
  assert.deepEqual(identityCalls, []);
});

test("si otro pedido cambió el acceso, responde conflicto y borra el usuario de Cognito recién creado", async () => {
  const { invite, deletedIdentities, sentEmails } = setup({
    saveResult: "conflict",
  });
  assert.deepEqual(await invite(), { kind: "conflict" });
  assert.deepEqual(deletedIdentities, ["sub-nuevo"]);
  assert.deepEqual(sentEmails, []);
});

test("en una organización con más de 98 sedes no se promueve a nadie, pero sí se invita a un USER, sin dejar un usuario de Cognito", async () => {
  const many = Array.from(
    { length: 99 },
    (_, index) => `01M6MSQWFCK15Q3X04AQEQ${String(index).padStart(4, "0")}`,
  );
  const promote = setup({ clinicIds: many });
  await assert.rejects(promote.invite(), /más sedes de las que caben/);
  assert.deepEqual(promote.identityCalls, []);

  const reception = setup({ clinicIds: many });
  assert.equal(
    (await reception.invite(body({ role: "USER" }))).kind,
    "assigned",
  );
});

test("la ruta de la organización responde las sedes que deja y conserva, y cada error con su código", async () => {
  const authorizeRequest = {
    execute: async () => ({
      kind: "authorized" as const,
      user: { id: OWNER },
      membership: {
        resourceId: ORGANIZATION,
        resourceType: "ORGANIZATION" as const,
        accountId: ACCOUNT,
        role: "ADMIN" as const,
      },
    }),
  } as never;
  const event = (inviteBody: unknown) => ({
    body: JSON.stringify(inviteBody),
    headers: {},
    pathParameters: { resourceId: ORGANIZATION },
    requestContext: { authorizer: { claims: { sub: "cognito-sub" } } },
  });

  const invalid = await handleInviteOrganizationUser(
    event({ ...body(), role: "DOCTOR" }),
    { authorizeRequest, inviteOrganizationUser: setup().useCase },
  );
  assert.equal(invalid.statusCode, 400);
  assert.deepEqual(JSON.parse(invalid.body), { message: "Elige un rol" });

  for (const [kind, status, message] of [
    [
      "other-account",
      422,
      "Ya existe una cuenta con este correo en otra cuenta",
    ],
    ["own-role", 409, "No puedes cambiar tu propio rol."],
    ["owner-role", 409, "El rol del dueño de la cuenta no se puede cambiar."],
    [
      "conflict",
      409,
      "Alguien acaba de cambiar el acceso de esta persona. Vuelve a intentarlo.",
    ],
  ] as const) {
    const response = await handleInviteOrganizationUser(event(body()), {
      authorizeRequest,
      inviteOrganizationUser: { execute: async () => ({ kind }) },
    });
    assert.equal(response.statusCode, status, kind);
    assert.deepEqual(JSON.parse(response.body), { message }, kind);
  }

  const demoted = setup({
    people: [person(OWNER), person(EXISTING, { email: "rosa@clinica.pe" })],
    memberships: [
      member(OWNER, ORGANIZATION, "ADMIN"),
      member(EXISTING, ORGANIZATION, "ADMIN"),
      member(EXISTING, SURCO, "DOCTOR"),
    ],
  });
  const response = await handleInviteOrganizationUser(
    event(body({ role: "USER" })),
    { authorizeRequest, inviteOrganizationUser: demoted.useCase },
  );
  assert.equal(response.statusCode, 200);
  assert.deepEqual(JSON.parse(response.body), {
    outcome: "updated",
    invitationSent: false,
    message:
      "Guardamos los cambios de Ana Rojas. Dejó de atender en Sede Surco.",
    stoppedAttending: [{ clinicId: SURCO, clinicName: "Sede Surco" }],
    stillAttending: [],
  });
});
