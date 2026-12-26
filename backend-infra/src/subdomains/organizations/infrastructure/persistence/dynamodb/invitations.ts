import { ConditionalCheckFailedException } from "@aws-sdk/client-dynamodb";
import {
  DeleteCommand,
  type DynamoDBDocumentClient,
  PutCommand,
} from "@aws-sdk/lib-dynamodb";
import type { ULID } from "ulid";
import { toEpochSeconds } from "../../../../../dynamodb/epoch-seconds";
import {
  type InvitationPk,
  invitationPk,
  NO_SORT_KEY,
  type NoSortKey,
} from "../../../../../dynamodb/keys";
import type { Invitation } from "../../../domain/invitation.entity";
import type { IInvitations } from "../../../domain/repository/invitations.repository";

export const INVITATION_ITEM_TYPE = "INVITATION";

// El ítem de la invitación (docs/spec/user-invitations, «Ítems»). Lo escribe
// `organizations`; `users` lo lee y lo borra al crear la contraseña.
export interface InvitationDynamoDBSchema {
  PK: InvitationPk;
  SK: NoSortKey;
  ItemType: typeof INVITATION_ITEM_TYPE;
  SecretHash: string;
  ResourceName: string;
  InvitedBy: ULID;
  IssuedAt: string;
  ExpiresAt: string;
  DeleteAfter: number;
}

export const fromInvitationToDynamo = (
  invitation: Invitation,
): InvitationDynamoDBSchema => ({
  PK: invitationPk(invitation.userId),
  SK: NO_SORT_KEY,
  ItemType: INVITATION_ITEM_TYPE,
  SecretHash: invitation.secretHash,
  ResourceName: invitation.resourceName,
  InvitedBy: invitation.invitedBy,
  IssuedAt: invitation.issuedAt.toISOString(),
  ExpiresAt: invitation.expiresAt.toISOString(),
  DeleteAfter: toEpochSeconds(invitation.expiresAt),
});

export class DynamoDBInvitations implements IInvitations {
  constructor(
    private readonly client: DynamoDBDocumentClient,
    private readonly tableName: string,
  ) {}

  async issue(invitation: Invitation, notIssuedSince: Date): Promise<boolean> {
    try {
      await this.client.send(
        new PutCommand({
          TableName: this.tableName,
          Item: fromInvitationToDynamo(invitation),
          // Las fechas ISO en UTC se comparan como texto.
          ConditionExpression:
            "attribute_not_exists(#PK) OR #IssuedAt <= :cooldownStart",
          ExpressionAttributeNames: { "#PK": "PK", "#IssuedAt": "IssuedAt" },
          ExpressionAttributeValues: {
            ":cooldownStart": notIssuedSince.toISOString(),
          },
        }),
      );
      return true;
    } catch (error) {
      if (error instanceof ConditionalCheckFailedException) return false;
      throw error;
    }
  }

  async withdraw(userId: ULID, secretHash: string): Promise<void> {
    try {
      await this.client.send(
        new DeleteCommand({
          TableName: this.tableName,
          Key: { PK: invitationPk(userId), SK: NO_SORT_KEY },
          ConditionExpression: "#SecretHash = :secretHash",
          ExpressionAttributeNames: { "#SecretHash": "SecretHash" },
          ExpressionAttributeValues: { ":secretHash": secretHash },
        }),
      );
    } catch (error) {
      // Otro pedido ya la renovó: la suya es la que vale.
      if (error instanceof ConditionalCheckFailedException) return;
      throw error;
    }
  }
}
