import { ConditionalCheckFailedException } from "@aws-sdk/client-dynamodb";
import {
  DeleteCommand,
  type DynamoDBDocumentClient,
  PutCommand,
} from "@aws-sdk/lib-dynamodb";
import type { ULID } from "ulid";
import { toEpochSeconds } from "../../../../../dynamodb/epoch-seconds";
import { NO_SORT_KEY, passwordResetPk } from "../../../../../dynamodb/keys";
import {
  PASSWORD_RESET_COOLDOWN_SECONDS,
  type PasswordReset,
} from "../../../domain/password-reset.entity";
import type { IPasswordResetRepository } from "../../../domain/repository/password-reset.repository";

export const PASSWORD_RESET_ITEM_TYPE = "PASSWORD_RESET";

export class PasswordResetRepository implements IPasswordResetRepository {
  constructor(
    private readonly client: DynamoDBDocumentClient,
    private readonly tableName: string,
  ) {}

  async saveUnlessRequestedRecently({
    userId,
    secretHash,
    createdAt,
    expiresAt,
  }: PasswordReset): Promise<boolean> {
    try {
      // El enlace nuevo reemplaza al anterior, así sólo sirve el último, pero
      // no si el anterior se pidió hace menos de un minuto. Se guarda el hash
      // del secreto, nunca el token.
      await this.client.send(
        new PutCommand({
          TableName: this.tableName,
          Item: {
            PK: passwordResetPk(userId),
            SK: NO_SORT_KEY,
            ItemType: PASSWORD_RESET_ITEM_TYPE,
            SecretHash: secretHash,
            CreatedAt: toEpochSeconds(createdAt),
            ExpiresAt: toEpochSeconds(expiresAt),
            // El TTL de DynamoDB borra tarde: `ExpiresAt` es el que vale.
            DeleteAfter: toEpochSeconds(expiresAt),
          },
          ConditionExpression:
            "attribute_not_exists(PK) OR #CreatedAt <= :cooldownEnd",
          ExpressionAttributeNames: { "#CreatedAt": "CreatedAt" },
          ExpressionAttributeValues: {
            ":cooldownEnd":
              toEpochSeconds(createdAt) - PASSWORD_RESET_COOLDOWN_SECONDS,
          },
        }),
      );
      return true;
    } catch (error) {
      if (error instanceof ConditionalCheckFailedException) return false;
      throw error;
    }
  }

  async consume(userId: ULID, secretHash: string, now: Date): Promise<boolean> {
    try {
      // Lo compara DynamoDB, y borrarlo lo gasta: el mismo enlace no sirve
      // dos veces aunque lleguen dos pedidos a la vez.
      await this.client.send(
        new DeleteCommand({
          TableName: this.tableName,
          Key: { PK: passwordResetPk(userId), SK: NO_SORT_KEY },
          ConditionExpression:
            "#ItemType = :itemType AND #SecretHash = :secretHash AND #ExpiresAt > :now",
          ExpressionAttributeNames: {
            "#ItemType": "ItemType",
            "#SecretHash": "SecretHash",
            "#ExpiresAt": "ExpiresAt",
          },
          ExpressionAttributeValues: {
            ":itemType": PASSWORD_RESET_ITEM_TYPE,
            ":secretHash": secretHash,
            ":now": toEpochSeconds(now),
          },
        }),
      );
      return true;
    } catch (error) {
      if (error instanceof ConditionalCheckFailedException) return false;
      throw error;
    }
  }
}
