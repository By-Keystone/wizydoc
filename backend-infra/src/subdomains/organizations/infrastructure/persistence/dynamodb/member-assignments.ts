import {
  type DynamoDBDocumentClient,
  TransactWriteCommand,
  type TransactWriteCommandInput,
} from "@aws-sdk/lib-dynamodb";
import type { ULID } from "ulid";
import { isLostRace } from "../../../../../dynamodb/lost-race";
import {
  membershipSk,
  NO_SORT_KEY,
  type NoSortKey,
  type UserCognitoGsi2Pk,
  type UserEmailGsi1Pk,
  type UserPk,
  userCognitoGsi2Pk,
  userEmailGsi1Pk,
  userPk,
} from "../../../../../dynamodb/keys";
import type {
  Assignment,
  IMemberAssignments,
  NewInvitee,
} from "../../../domain/repository/member-assignments.repository";
import { fromMembershipToDynamo } from "./organization.mappers";

type TransactItem = NonNullable<
  TransactWriteCommandInput["TransactItems"]
>[number];

const USER_ITEM_TYPE = "USER";

// El usuario de una persona invitada. El ítem `USER` lo escribe también
// `users` al registrarse: aquí van los mismos atributos que lee la sesión, más
// `PasswordPending`, que quita `users` al crear la contraseña. Las pruebas de
// contrato comprueban que `users` y `authorization` lo leen.
export interface InviteeUserDynamoDBSchema {
  PK: UserPk;
  SK: NoSortKey;
  ItemType: typeof USER_ITEM_TYPE;
  GSI1PK: UserEmailGsi1Pk;
  GSI1SK: NoSortKey;
  GSI2PK: UserCognitoGsi2Pk;
  GSI2SK: NoSortKey;
  Id: ULID;
  Email: string;
  // Nace confirmado y con el onboarding terminado: no hace el de los dueños.
  Confirmed: true;
  AccountId: ULID;
  CognitoSub: string;
  GivenName: string;
  FamilyName: string;
  Phone: string;
  OnboardingCompletedAt: string;
  PasswordPending: true;
}

export const fromInviteeToDynamo = (
  invitee: NewInvitee,
): InviteeUserDynamoDBSchema => ({
  PK: userPk(invitee.id),
  SK: NO_SORT_KEY,
  ItemType: USER_ITEM_TYPE,
  GSI1PK: userEmailGsi1Pk(invitee.email),
  GSI1SK: NO_SORT_KEY,
  GSI2PK: userCognitoGsi2Pk(invitee.cognitoSub),
  GSI2SK: NO_SORT_KEY,
  Id: invitee.id,
  Email: invitee.email,
  Confirmed: true,
  AccountId: invitee.accountId,
  CognitoSub: invitee.cognitoSub,
  GivenName: invitee.name,
  FamilyName: invitee.lastName,
  Phone: invitee.phone,
  OnboardingCompletedAt: invitee.createdAt.toISOString(),
  PasswordPending: true,
});

export class DynamoDBMemberAssignments implements IMemberAssignments {
  constructor(
    private readonly client: DynamoDBDocumentClient,
    private readonly tableName: string,
  ) {}

  async save({
    newInvitee,
    changes,
    removals = [],
  }: Assignment): Promise<"saved" | "conflict"> {
    const items: TransactItem[] = [
      ...(newInvitee
        ? [
            {
              Put: {
                TableName: this.tableName,
                Item: fromInviteeToDynamo(newInvitee),
                // El id es nuevo: esto no es lo que garantiza un usuario por
                // correo, que lo garantiza Cognito al crear el suyo.
                ConditionExpression: "attribute_not_exists(#PK)",
                ExpressionAttributeNames: { "#PK": "PK" },
              },
            },
          ]
        : []),
      ...changes.map(
        ({ membership, previousRole }): TransactItem => ({
          Put: {
            TableName: this.tableName,
            Item: fromMembershipToDynamo(membership),
            ...(previousRole === null
              ? {
                  ConditionExpression: "attribute_not_exists(#PK)",
                  ExpressionAttributeNames: { "#PK": "PK" },
                }
              : {
                  ConditionExpression: "#Role = :previousRole",
                  ExpressionAttributeNames: { "#Role": "Role" },
                  ExpressionAttributeValues: { ":previousRole": previousRole },
                }),
          },
        }),
      ),
      ...removals.map(
        ({ userId, resourceId, role }): TransactItem => ({
          Delete: {
            TableName: this.tableName,
            Key: { PK: userPk(userId), SK: membershipSk(resourceId) },
            ConditionExpression: "#Role = :role",
            ExpressionAttributeNames: { "#Role": "Role" },
            ExpressionAttributeValues: { ":role": role },
          },
        }),
      ),
    ];
    // DynamoDB rechaza una transacción vacía.
    if (items.length === 0) return "saved";
    try {
      await this.client.send(
        new TransactWriteCommand({ TransactItems: items }),
      );
      return "saved";
    } catch (error) {
      if (isLostRace(error)) return "conflict";
      throw error;
    }
  }
}
