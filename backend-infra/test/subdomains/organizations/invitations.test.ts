import assert from "node:assert/strict";
import { test } from "node:test";
import {
  UserNotFoundException,
  UsernameExistsException,
} from "@aws-sdk/client-cognito-identity-provider";
import { ConditionalCheckFailedException } from "@aws-sdk/client-dynamodb";
import type {
  DeleteCommandInput,
  PutCommandInput,
} from "@aws-sdk/lib-dynamodb";
import {
  createInvitation,
  hashInvitationSecret,
  INVITATION_LIFETIME_MINUTES,
  invitationCooldownStart,
} from "../../../src/subdomains/organizations/domain/invitation.entity";
import { CognitoInviteeIdentities } from "../../../src/subdomains/organizations/infrastructure/identity-provider/cognito/invitee-identities";
import { SesInvitationEmails } from "../../../src/subdomains/organizations/infrastructure/email/ses/invitation-emails";
import { DynamoDBInvitations } from "../../../src/subdomains/organizations/infrastructure/persistence/dynamodb/invitations";
import { capturingClient, cognitoClient } from "../../fakes";

const USER = "01M6MSQWFCK15Q3X04AQEQ0U01";
const ADMIN = "01M6MSQWFCK15Q3X04AQEQ0U02";
const NOW = new Date("2026-12-20T15:00:00.000Z");

const invitation = createInvitation(
  { userId: USER, resourceName: "Sede Miraflores", invitedBy: ADMIN },
  NOW,
);

test("la invitación lleva un token <usuario>.<secreto> que dura un día, y sólo guarda el hash del secreto", () => {
  const [userId, secret] = invitation.token.split(".");
  assert.equal(userId, USER);
  assert.match(secret ?? "", /^[A-Za-z0-9_-]{43}$/);
  assert.equal(invitation.secretHash, hashInvitationSecret(secret ?? ""));
  assert.equal(INVITATION_LIFETIME_MINUTES, 24 * 60);
  assert.deepEqual(invitation.expiresAt, new Date("2026-12-21T15:00:00.000Z"));
  assert.deepEqual(
    invitationCooldownStart(NOW),
    new Date("2026-12-20T14:55:00.000Z"),
  );
});

test("guardar la invitación reemplaza la anterior salvo que se haya mandado otra en los últimos 5 minutos, y vence sola", async () => {
  const { client, inputs } = capturingClient();
  assert.equal(
    await new DynamoDBInvitations(client, "MainTable").issue(
      invitation,
      invitationCooldownStart(NOW),
    ),
    true,
  );
  const [put] = inputs as PutCommandInput[];
  assert.deepEqual(put.Item, {
    PK: `INVITATION#${USER}`,
    SK: "!",
    ItemType: "INVITATION",
    SecretHash: invitation.secretHash,
    ResourceName: "Sede Miraflores",
    InvitedBy: ADMIN,
    IssuedAt: "2026-12-20T15:00:00.000Z",
    ExpiresAt: "2026-12-21T15:00:00.000Z",
    DeleteAfter: Date.parse("2026-12-21T15:00:00.000Z") / 1000,
  });
  assert.equal(
    put.ConditionExpression,
    "attribute_not_exists(#PK) OR #IssuedAt <= :cooldownStart",
  );
  assert.deepEqual(put.ExpressionAttributeValues, {
    ":cooldownStart": "2026-12-20T14:55:00.000Z",
  });
  assert.equal(JSON.stringify(put).includes(invitation.token), false);

  const recent = capturingClient({
    failure: new ConditionalCheckFailedException({
      message: "reciente",
      $metadata: {},
    }),
  });
  assert.equal(
    await new DynamoDBInvitations(recent.client, "MainTable").issue(
      invitation,
      invitationCooldownStart(NOW),
    ),
    false,
  );
});

test("retirar la invitación sólo la borra si todavía es la misma", async () => {
  const { client, inputs } = capturingClient();
  await new DynamoDBInvitations(client, "MainTable").withdraw(
    USER,
    invitation.secretHash,
  );
  const [remove] = inputs as DeleteCommandInput[];
  assert.deepEqual(remove.Key, { PK: `INVITATION#${USER}`, SK: "!" });
  assert.equal(remove.ConditionExpression, "#SecretHash = :secretHash");
  assert.deepEqual(remove.ExpressionAttributeValues, {
    ":secretHash": invitation.secretHash,
  });

  const replaced = capturingClient({
    failure: new ConditionalCheckFailedException({
      message: "renovada",
      $metadata: {},
    }),
  });
  // Otro pedido la renovó: no es un error, y la nueva queda.
  await assert.doesNotReject(
    new DynamoDBInvitations(replaced.client, "MainTable").withdraw(
      USER,
      invitation.secretHash,
    ),
  );
});

test("un error que no es de la condición no se oculta al guardar ni al retirar", async () => {
  const failing = capturingClient({ failure: new Error("DynamoDB caído") });
  const invitations = new DynamoDBInvitations(failing.client, "MainTable");
  await assert.rejects(
    invitations.issue(invitation, invitationCooldownStart(NOW)),
    /DynamoDB caído/,
  );
  await assert.rejects(
    invitations.withdraw(USER, invitation.secretHash),
    /DynamoDB caído/,
  );
});

test("el usuario de Cognito del invitado se crea con su correo, sin contraseña ni correo de Cognito, y uno que ya existe no se duplica", async () => {
  const { client, sent } = cognitoClient({
    AdminCreateUserCommand: {
      User: { Attributes: [{ Name: "sub", Value: "sub-nuevo" }] },
    },
  });
  const identities = new CognitoInviteeIdentities(client, "pool-1");

  assert.equal(
    await identities.createWithoutPassword("rosa@clinica.pe"),
    "sub-nuevo",
  );
  const [create] = sent;
  assert.equal(create?.name, "AdminCreateUserCommand");
  assert.deepEqual(create?.input, {
    UserPoolId: "pool-1",
    Username: "rosa@clinica.pe",
    UserAttributes: [
      { Name: "email", Value: "rosa@clinica.pe" },
      { Name: "email_verified", Value: "true" },
    ],
    MessageAction: "SUPPRESS",
  });
  assert.equal("TemporaryPassword" in (create?.input ?? {}), false);

  const taken = cognitoClient({
    AdminCreateUserCommand: new UsernameExistsException({
      message: "existe",
      $metadata: {},
    }),
  });
  assert.equal(
    await new CognitoInviteeIdentities(
      taken.client,
      "pool-1",
    ).createWithoutPassword("rosa@clinica.pe"),
    undefined,
  );

  const withoutSub = cognitoClient({ AdminCreateUserCommand: { User: {} } });
  await assert.rejects(
    new CognitoInviteeIdentities(
      withoutSub.client,
      "pool-1",
    ).createWithoutPassword("rosa@clinica.pe"),
    /no devolvió el sub/,
  );

  const removal = cognitoClient({});
  await new CognitoInviteeIdentities(removal.client, "pool-1").delete(
    "sub-nuevo",
  );
  assert.deepEqual(removal.sent, [
    {
      name: "AdminDeleteUserCommand",
      input: { UserPoolId: "pool-1", Username: "sub-nuevo" },
    },
  ]);
});

test("sólo se borra el usuario de Cognito de un invitado sin contraseña creado antes del límite", async () => {
  const cutoff = new Date("2026-12-20T14:59:00.000Z");
  for (const [user, deleted] of [
    [
      {
        Username: "sub-suelto",
        UserStatus: "FORCE_CHANGE_PASSWORD",
        UserCreateDate: new Date("2026-12-20T14:00:00.000Z"),
      },
      true,
    ],
    [
      {
        UserStatus: "FORCE_CHANGE_PASSWORD",
        UserCreateDate: new Date("2026-12-20T14:59:30.000Z"),
      },
      false,
    ],
    [
      {
        UserStatus: "CONFIRMED",
        UserCreateDate: new Date("2026-12-20T14:00:00.000Z"),
      },
      false,
    ],
  ] as const) {
    const { client, sent } = cognitoClient({ AdminGetUserCommand: user });
    assert.equal(
      await new CognitoInviteeIdentities(client, "pool-1").deleteStaleInvitee(
        "rosa@clinica.pe",
        cutoff,
      ),
      deleted,
      user.UserStatus,
    );
    assert.equal(
      sent.some(({ name }) => name === "AdminDeleteUserCommand"),
      deleted,
    );
    if (deleted) {
      // Por el usuario leído, no por el correo.
      assert.deepEqual(
        sent.find(({ name }) => name === "AdminDeleteUserCommand")?.input,
        { UserPoolId: "pool-1", Username: "sub-suelto" },
      );
    }
  }

  const missing = cognitoClient({
    AdminGetUserCommand: new UserNotFoundException({
      message: "no existe",
      $metadata: {},
    }),
  });
  assert.equal(
    await new CognitoInviteeIdentities(
      missing.client,
      "pool-1",
    ).deleteStaleInvitee("rosa@clinica.pe", cutoff),
    false,
  );
});

test("el correo de la invitación lleva el nombre, el recurso y el link a /invite/accept con el token", async () => {
  const sent: { input: Record<string, unknown> }[] = [];
  const ses = {
    send: async (command: { input: Record<string, unknown> }) => {
      sent.push(command);
      return {};
    },
  } as never;

  await new SesInvitationEmails(ses, {
    fromAddress: "WizyDoc <no-reply@wizydoc.app>",
    frontendUrl: "https://app.wizydoc.app",
    templateName: "BackendTest-user-invitation",
  }).sendInvitation({
    email: "rosa@clinica.pe",
    fullName: "Rosa Quispe",
    resourceName: "Sede Miraflores",
    token: invitation.token,
  });

  const [email] = sent;
  const content = email?.input.Content as {
    Template: { TemplateName: string; TemplateData: string };
  };
  assert.deepEqual(email?.input.Destination, {
    ToAddresses: ["rosa@clinica.pe"],
  });
  assert.equal(content.Template.TemplateName, "BackendTest-user-invitation");
  assert.deepEqual(JSON.parse(content.Template.TemplateData), {
    name: "Rosa Quispe",
    resourceName: "Sede Miraflores",
    inviteUrl: `https://app.wizydoc.app/invite/accept?token=${encodeURIComponent(invitation.token)}`,
  });
});
