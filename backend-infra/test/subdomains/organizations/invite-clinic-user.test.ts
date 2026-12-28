import assert from "node:assert/strict";
import { test } from "node:test";
import type { ULID } from "ulid";
import {
  type InviteClinicUserBody,
  InviteClinicUserUseCase,
  inviteClinicUserBodySchema,
} from "../../../src/subdomains/organizations/application/invite-clinic-user.usecase";
import { InviteeSteps } from "../../../src/subdomains/organizations/application/invitee-steps";
import type { InvitationEmail } from "../../../src/subdomains/organizations/application/ports/invitation-emails.port";
import type { Invitation } from "../../../src/subdomains/organizations/domain/invitation.entity";
import type { Assignment } from "../../../src/subdomains/organizations/domain/repository/member-assignments.repository";
import type {
  Member,
  Person,
} from "../../../src/subdomains/organizations/domain/repository/organization-members.repository";
import { handleInviteClinicUser } from "../../../src/subdomains/organizations/handlers/invite-clinic-user.http";

const ACCOUNT = "01M6MSQWFCK15Q3X04AQEQ0SA1";
const OTHER_ACCOUNT = "01M6MSQWFCK15Q3X04AQEQ0SA2";
const ORGANIZATION = "01M6MSQWFCK15Q3X04AQEQ0SB1";
const CLINIC = "01M6MSQWFCK15Q3X04AQEQ0SC1";
const OWNER = "01M6MSQWFCK15Q3X04AQEQ0U01";
const CLINIC_ADMIN = "01M6MSQWFCK15Q3X04AQEQ0U02";
const EXISTING = "01M6MSQWFCK15Q3X04AQEQ0U03";
const NEW_ID = "01M6MSQWFCK15Q3X04AQEQ0U09";
const NOW = new Date("2026-12-20T15:00:00.000Z");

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
  fields: Partial<Record<keyof InviteClinicUserBody, unknown>> = {},
): InviteClinicUserBody =>
  inviteClinicUserBodySchema.parse({
    email: "Rosa@Clinica.PE ",
    name: "Rosa",
    lastName: "Quispe",
    phone: "987 654 321",
    role: "DOCTOR",
    specialties: ["Pediatría"],
    ...fields,
  });

const setup = ({
  people = [person(OWNER), person(CLINIC_ADMIN), person(EXISTING)],
  memberships = [
    member(OWNER, ORGANIZATION, "ADMIN"),
    member(CLINIC_ADMIN, CLINIC, "ADMIN"),
  ],
  // `null`: Cognito ya tiene un usuario con ese correo.
  cognito = "sub-nuevo" as string | null,
  saveResult = "saved" as "saved" | "conflict" | "throws",
  // Lo que encuentra la segunda lectura del correo, si Cognito ya lo tiene.
  createdMeanwhile = undefined as Person | undefined,
  staleInvitee = false,
  issued = true,
  emailFails = false,
} = {}) => {
  const saved: Assignment[] = [];
  const issuedInvitations: Invitation[] = [];
  const withdrawn: string[] = [];
  const deletedIdentities: string[] = [];
  const sentEmails: InvitationEmail[] = [];
  const identityCalls: string[] = [];
  let emailLookups = 0;
  let creations = 0;
  const useCase = new InviteClinicUserUseCase(
    {
      findClinics: async (ids) =>
        ids.includes(CLINIC)
          ? [
              {
                id: CLINIC,
                name: "Sede Miraflores",
                address: "Av. Larco 123",
                organizationId: ORGANIZATION,
              },
            ]
          : [],
    },
    {
      findPersonByEmail: async (email) => {
        emailLookups += 1;
        if (emailLookups > 1 && createdMeanwhile) return createdMeanwhile;
        return [
          ...people,
          person(OTHER_ACCOUNT, {
            accountId: OTHER_ACCOUNT,
            email: "otra@clinica.pe",
          }),
        ].find((candidate) => candidate.email === email);
      },
      membershipsOf: async (userId) =>
        memberships.filter((candidate) => candidate.userId === userId),
    },
    { findOwnerUserId: async () => OWNER },
    new InviteeSteps(
      {
        createWithoutPassword: async () => {
          identityCalls.push("create");
          creations += 1;
          // Después de borrar el usuario suelto, el correo queda libre.
          if (staleInvitee && creations > 1) return "sub-nuevo";
          return cognito ?? undefined;
        },
        delete: async (sub) => {
          deletedIdentities.push(sub);
        },
        deleteStaleInvitee: async () => {
          identityCalls.push("delete-stale");
          return staleInvitee;
        },
      },
      {
        save: async (assignment) => {
          saved.push(assignment);
          if (saveResult === "throws") throw new Error("DynamoDB caído");
          return saveResult;
        },
      },
      {
        issue: async (invitation) => {
          if (issued) issuedInvitations.push(invitation);
          return issued;
        },
        withdraw: async (_userId, secretHash) => {
          withdrawn.push(secretHash);
        },
      },
      {
        sendInvitation: async (email) => {
          if (emailFails) throw new Error("SES caído");
          sentEmails.push(email);
        },
      },
      () => NOW,
      () => NEW_ID,
    ),
  );
  const invite = (
    inviteBody: InviteClinicUserBody = body(),
    invitedBy: ULID = OWNER,
  ) =>
    useCase.execute({
      accountId: ACCOUNT,
      clinicId: CLINIC,
      invitedBy,
      body: inviteBody,
    });
  return {
    useCase,
    invite,
    identityCalls,
    saved,
    issuedInvitations,
    withdrawn,
    deletedIdentities,
    sentEmails,
  };
};

test("Invitar a un médico nuevo a una sede le da acceso desde ya, con sus especialidades, y le manda un correo con el link", async () => {
  const { invite, saved, issuedInvitations, sentEmails } = setup();

  assert.deepEqual(await invite(), {
    kind: "assigned",
    outcome: "created",
    invitationSent: true,
    message:
      "Invitación enviada. Rosa Quispe aparece en los usuarios de Sede Miraflores.",
  });
  assert.deepEqual(saved, [
    {
      newInvitee: {
        id: NEW_ID,
        accountId: ACCOUNT,
        email: "rosa@clinica.pe",
        name: "Rosa",
        lastName: "Quispe",
        phone: "+51987654321",
        cognitoSub: "sub-nuevo",
        createdAt: NOW,
      },
      changes: [
        {
          membership: {
            userId: NEW_ID,
            resourceId: CLINIC,
            resourceType: "CLINIC",
            accountId: ACCOUNT,
            role: "DOCTOR",
            specialties: ["Pediatría"],
          },
          previousRole: null,
        },
      ],
    },
  ]);
  assert.equal(issuedInvitations[0]?.userId, NEW_ID);
  assert.equal(issuedInvitations[0]?.resourceName, "Sede Miraflores");
  assert.equal(issuedInvitations[0]?.invitedBy, OWNER);
  assert.deepEqual(sentEmails, [
    {
      email: "rosa@clinica.pe",
      fullName: "Rosa Quispe",
      resourceName: "Sede Miraflores",
      token: issuedInvitations[0]?.token,
    },
  ]);
});

test("Invitar de nuevo antes de 5 minutos no manda otro correo", async () => {
  const { invite, sentEmails } = setup({
    people: [
      person(OWNER),
      person(EXISTING, { email: "rosa@clinica.pe", passwordPending: true }),
    ],
    memberships: [
      member(OWNER, ORGANIZATION, "ADMIN"),
      member(EXISTING, CLINIC, "DOCTOR"),
    ],
    issued: false,
  });

  assert.deepEqual(await invite(), {
    kind: "assigned",
    outcome: "updated",
    invitationSent: false,
    message: "Guardamos los cambios de Ana Rojas.",
  });
  assert.deepEqual(sentEmails, []);
});

test("Invitar un correo de otra cuenta responde 422 y no crea nada", async () => {
  const { invite, saved, sentEmails, identityCalls } = setup();

  assert.deepEqual(await invite(body({ email: "otra@clinica.pe" })), {
    kind: "other-account",
  });
  assert.deepEqual(identityCalls, []);
  assert.deepEqual(saved, []);
  assert.deepEqual(sentEmails, []);
});

test("Nadie cambia su propio rol ni el del dueño, y un ADMIN directo de la sede no le quita la sede a un médico", async () => {
  const doctorOwner = setup({
    people: [person(OWNER, { email: "rosa@clinica.pe" }), person(CLINIC_ADMIN)],
    memberships: [
      member(OWNER, ORGANIZATION, "ADMIN"),
      member(OWNER, CLINIC, "DOCTOR"),
      member(CLINIC_ADMIN, CLINIC, "ADMIN"),
    ],
  });
  // El dueño a sí mismo, y un administrador al dueño.
  assert.deepEqual(await doctorOwner.invite(body({ role: "USER" })), {
    kind: "own-role",
  });
  assert.deepEqual(
    await doctorOwner.invite(body({ role: "USER" }), CLINIC_ADMIN),
    { kind: "owner-role" },
  );
  // Sumar al dueño como médico de una sede donde era USER sí se puede.
  const ownerAsUser = setup({
    people: [person(OWNER, { email: "rosa@clinica.pe" }), person(CLINIC_ADMIN)],
    memberships: [
      member(OWNER, ORGANIZATION, "ADMIN"),
      member(OWNER, CLINIC, "USER"),
      member(CLINIC_ADMIN, ORGANIZATION, "ADMIN"),
    ],
  });
  assert.equal(
    (await ownerAsUser.invite(body(), CLINIC_ADMIN)).kind,
    "assigned",
  );

  // Con el mismo rol no es cambiarlo: el dueño corrige sus especialidades.
  assert.equal(
    (await doctorOwner.invite(body({ specialties: ["Cardiología"] }))).kind,
    "assigned",
  );

  const doctor = setup({
    people: [
      person(OWNER),
      person(CLINIC_ADMIN),
      person(EXISTING, { email: "rosa@clinica.pe" }),
    ],
    memberships: [
      member(OWNER, ORGANIZATION, "ADMIN"),
      member(CLINIC_ADMIN, CLINIC, "ADMIN"),
      member(EXISTING, CLINIC, "DOCTOR"),
    ],
  });
  assert.deepEqual(await doctor.invite(body({ role: "USER" }), CLINIC_ADMIN), {
    kind: "doctor-forbidden",
  });
  assert.deepEqual(doctor.saved, []);
  assert.deepEqual(doctorOwner.identityCalls, []);
});

test("el rol de un administrador directo de la sede no se cambia", async () => {
  const { invite, saved } = setup({
    people: [person(OWNER), person(CLINIC_ADMIN, { email: "rosa@clinica.pe" })],
  });

  assert.deepEqual(await invite(body({ role: "USER" })), {
    kind: "clinic-admin",
  });
  assert.deepEqual(saved, []);
});

test("sólo un ADMIN de la organización invita a un médico, porque le asigna especialidades", async () => {
  const { invite, saved } = setup();

  assert.deepEqual(await invite(body(), CLINIC_ADMIN), {
    kind: "doctor-forbidden",
  });
  assert.deepEqual(saved, []);
  // Un `USER` sí lo puede invitar.
  assert.equal(
    (await invite(body({ role: "USER", specialties: undefined }), CLINIC_ADMIN))
      .kind,
    "assigned",
  );
});

test("a quien ya tiene contraseña se le da acceso sin mandarle correo", async () => {
  const { invite, sentEmails, saved } = setup({
    people: [person(OWNER), person(EXISTING, { email: "rosa@clinica.pe" })],
  });

  assert.deepEqual(await invite(body({ role: "USER" })), {
    kind: "assigned",
    outcome: "created",
    invitationSent: false,
    message: "Listo. Ana Rojas ya tiene acceso a Sede Miraflores.",
  });
  assert.deepEqual(sentEmails, []);
  assert.equal(saved[0]?.newInvitee, undefined);
  assert.equal(saved[0]?.changes[0]?.membership.specialties, undefined);
});

test("el dueño que se suma como médico a una sede recibe el mensaje de configurar sus horarios", async () => {
  const { invite } = setup({
    people: [person(OWNER, { email: "rosa@clinica.pe" })],
  });

  assert.deepEqual(await invite(), {
    kind: "assigned",
    outcome: "created",
    invitationSent: false,
    message:
      "Listo. Ya atiendes en Sede Miraflores. Configura tus horarios para aparecer en el link de reserva.",
  });
});

test("si otro pedido cambió el acceso antes de escribir, responde conflicto y borra el usuario de Cognito que creó", async () => {
  const { invite, deletedIdentities, sentEmails } = setup({
    saveResult: "conflict",
  });

  assert.deepEqual(await invite(), { kind: "conflict" });
  assert.deepEqual(deletedIdentities, ["sub-nuevo"]);
  assert.deepEqual(sentEmails, []);

  // Cognito ya tenía el correo, pero la tabla todavía no: otro pedido en curso.
  assert.deepEqual(await setup({ cognito: null }).invite(), {
    kind: "conflict",
  });
});

test("si la transacción falla por cualquier error, se borra el usuario de Cognito recién creado", async () => {
  const { invite, deletedIdentities } = setup({ saveResult: "throws" });

  await assert.rejects(invite(), /DynamoDB caído/);
  assert.deepEqual(deletedIdentities, ["sub-nuevo"]);
});

test("un ADMIN directo de la sede que invita a un médico no deja un usuario de Cognito", async () => {
  const { invite, identityCalls } = setup();

  assert.deepEqual(await invite(body(), CLINIC_ADMIN), {
    kind: "doctor-forbidden",
  });
  assert.deepEqual(identityCalls, []);
});

test("si Cognito ya tiene el correo, se relee a la persona: la que otro pedido acaba de guardar, o el usuario suelto de un pedido que falló", async () => {
  // Otro pedido la guardó en la misma cuenta: se le da acceso a ella.
  const meanwhile = person(EXISTING, {
    email: "rosa@clinica.pe",
    passwordPending: true,
  });
  const reread = setup({ cognito: null, createdMeanwhile: meanwhile });
  const result = await reread.invite();
  assert.equal(result.kind, "assigned");
  assert.equal(reread.saved[0]?.newInvitee, undefined);
  assert.equal(reread.saved[0]?.changes[0]?.membership.userId, EXISTING);

  // Otro pedido la guardó en otra cuenta: 422.
  assert.deepEqual(
    await setup({
      cognito: null,
      createdMeanwhile: { ...meanwhile, accountId: OTHER_ACCOUNT },
    }).invite(),
    { kind: "other-account" },
  );

  // Un usuario suelto, de hace más de un minuto: se borra y se crea otro.
  const stale = setup({ cognito: null, staleInvitee: true });
  assert.equal((await stale.invite()).kind, "assigned");
  assert.deepEqual(stale.identityCalls, ["create", "delete-stale", "create"]);
  assert.equal(stale.saved[0]?.newInvitee?.cognitoSub, "sub-nuevo");
});

test("si el correo falla, se retira la invitación recién guardada y el pedido falla", async () => {
  const { invite, issuedInvitations, withdrawn } = setup({ emailFails: true });

  await assert.rejects(invite(), /SES caído/);
  assert.deepEqual(withdrawn, [issuedInvitations[0]?.secretHash]);
});

test("un médico necesita de 1 a 5 especialidades de la lista, sin repetir, y el correo y el celular se normalizan", () => {
  for (const specialties of [
    undefined,
    [],
    ["Pediatría", "Pediatría"],
    ["Inventada"],
    [
      "Pediatría",
      "Cardiología",
      "Dermatología",
      "Neurología",
      "Urología",
      "Geriatría",
    ],
  ]) {
    const parsed = inviteClinicUserBodySchema.safeParse({
      email: "rosa@clinica.pe",
      name: "Rosa",
      lastName: "Quispe",
      phone: "987654321",
      role: "DOCTOR",
      specialties,
    });
    assert.equal(parsed.success, false, JSON.stringify(specialties));
    assert.equal(
      parsed.error?.issues[0]?.message,
      "Elige de 1 a 5 especialidades de la lista.",
    );
  }
  const parsed = body();
  assert.equal(parsed.email, "rosa@clinica.pe");
  assert.equal(parsed.phone, "+51987654321");
});

test("la ruta valida el cuerpo antes de la sesión y traduce cada caso a su código", async () => {
  let authorized = 0;
  const authorizeRequest = {
    execute: async () => {
      authorized += 1;
      return authorizedResult(OWNER);
    },
  } as never;
  const invalid = await handleInviteClinicUser(
    { ...eventFor(body()), body: JSON.stringify({ email: "no-es-correo" }) },
    {
      authorizeRequest,
      inviteClinicUser: {
        execute: async () => ({ kind: "conflict" as const }),
      },
    },
  );
  assert.equal(invalid.statusCode, 400);
  assert.deepEqual(JSON.parse(invalid.body), { message: "Correo inválido" });
  assert.equal(authorized, 0);

  for (const [kind, status, message] of [
    [
      "doctor-forbidden",
      403,
      "Solo un administrador puede cambiar especialidades.",
    ],
    ["own-role", 409, "No puedes cambiar tu propio rol."],
    ["owner-role", 409, "El rol del dueño de la cuenta no se puede cambiar."],
    [
      "other-account",
      422,
      "Ya existe una cuenta con este correo en otra cuenta",
    ],
    [
      "clinic-admin",
      409,
      "El rol de un administrador de la sede no se puede cambiar.",
    ],
    [
      "conflict",
      409,
      "Alguien acaba de cambiar el acceso de esta persona. Vuelve a intentarlo.",
    ],
  ] as const) {
    const response = await handleInviteClinicUser(eventFor(body()), {
      authorizeRequest,
      inviteClinicUser: { execute: async () => ({ kind }) },
    });
    assert.equal(response.statusCode, status, kind);
    assert.deepEqual(JSON.parse(response.body), { message }, kind);
  }

  const failed = await handleInviteClinicUser(eventFor(body()), {
    authorizeRequest,
    inviteClinicUser: setup({ emailFails: true }).useCase,
  });
  assert.equal(failed.statusCode, 500);
  assert.deepEqual(JSON.parse(failed.body), {
    message: "Ha ocurrido un error al invitar al usuario",
  });

  const assigned = await handleInviteClinicUser(eventFor(body()), {
    authorizeRequest,
    inviteClinicUser: setup().useCase,
  });
  assert.equal(assigned.statusCode, 200);
  assert.deepEqual(JSON.parse(assigned.body), {
    outcome: "created",
    invitationSent: true,
    message:
      "Invitación enviada. Rosa Quispe aparece en los usuarios de Sede Miraflores.",
  });
});

function authorizedResult(userId: ULID) {
  return {
    kind: "authorized" as const,
    user: { id: userId },
    membership: {
      resourceId: CLINIC,
      resourceType: "CLINIC" as const,
      accountId: ACCOUNT,
      role: "ADMIN" as const,
    },
  };
}

function eventFor(inviteBody: InviteClinicUserBody) {
  return {
    body: JSON.stringify(inviteBody),
    headers: {},
    pathParameters: { resourceId: CLINIC },
    requestContext: { authorizer: { claims: { sub: "cognito-sub" } } },
  };
}
