import {
  type DynamoDBDocumentClient,
  GetCommand,
  QueryCommand,
  TransactWriteCommand,
} from "@aws-sdk/lib-dynamodb";
import type { ULID } from "ulid";
import type { Account } from "../../../domain/account.entity";
import type {
  IUserRepository,
  PasswordResetRecipient,
  VerificationToCommit,
} from "../../../domain/repository/user.repository";
import type { TermsAcceptance } from "../../../domain/terms-acceptance.entity";
import type { User } from "../../../domain/user.entity";
import type { EmailVO } from "../../../domain/value-objects/email.vo";
import { fromAccountToDynamo } from "./account.mappers";
import {
  NO_SORT_KEY,
  signUpVerificationTokenPk,
  userCognitoGsi2Pk,
  userEmailGsi1Pk,
  userPk,
} from "../../../../../dynamodb/keys";
import { isLostRace } from "../../../../../dynamodb/lost-race";
import { fromTermsAcceptanceToDynamo } from "./terms-acceptance.mappers";
import { fromDomainToDynamo } from "./user.mappers";
import { USER_ITEM_TYPE, type UsersDynamoDBSchema } from "./user.schema";

const ONLY_IF_NEW = "attribute_not_exists(PK)";
const ONLY_IF_VERIFICATION_IS_VALID =
  "attribute_exists(PK) AND Email = :email AND DeleteAfter > :now";

export class UserRepository implements IUserRepository {
  constructor(
    private readonly client: DynamoDBDocumentClient,
    private readonly tableName: string,
    private readonly nowInMilliseconds: () => number = Date.now,
  ) {}

  async createConfirmed(
    user: User,
    account: Account,
    { email, tokenHash }: VerificationToCommit,
    termsAcceptance?: TermsAcceptance,
  ): Promise<boolean> {
    const recordsToCreate = [
      fromDomainToDynamo(user),
      fromAccountToDynamo(account),
      ...(termsAcceptance
        ? [fromTermsAcceptanceToDynamo(termsAcceptance)]
        : []),
    ];

    try {
      await this.client.send(
        new TransactWriteCommand({
          TransactItems: [
            ...recordsToCreate.map((record) => ({
              Put: {
                TableName: this.tableName,
                Item: record,
                ConditionExpression: ONLY_IF_NEW,
              },
            })),
            {
              Delete: {
                TableName: this.tableName,
                Key: {
                  PK: signUpVerificationTokenPk(tokenHash),
                  SK: NO_SORT_KEY,
                },
                ConditionExpression: ONLY_IF_VERIFICATION_IS_VALID,
                ExpressionAttributeValues: {
                  ":email": email,
                  ":now": Math.floor(this.nowInMilliseconds() / 1000),
                },
              },
            },
          ],
        }),
      );
      return true;
    } catch (error) {
      if (isLostRace(error)) return false;
      throw error;
    }
  }

  async existsByEmail(email: EmailVO): Promise<boolean> {
    const { Items } = await this.client.send(
      new QueryCommand({
        TableName: this.tableName,
        IndexName: "GSI1",
        KeyConditionExpression: "#GSI1PK = :gsi1pk",
        ProjectionExpression: "#ItemType",
        ExpressionAttributeValues: { ":gsi1pk": userEmailGsi1Pk(email) },
        ExpressionAttributeNames: {
          "#GSI1PK": "GSI1PK",
          "#ItemType": "ItemType",
        },
        Limit: 1,
      }),
    );

    return Items?.[0]?.ItemType === USER_ITEM_TYPE;
  }

  async findPasswordResetRecipient(
    email: EmailVO,
  ): Promise<PasswordResetRecipient | undefined> {
    const { Items } = await this.client.send(
      new QueryCommand({
        TableName: this.tableName,
        IndexName: "GSI1",
        KeyConditionExpression: "#GSI1PK = :gsi1pk",
        ProjectionExpression: "#ItemType, #Id, #GivenName",
        ExpressionAttributeValues: { ":gsi1pk": userEmailGsi1Pk(email) },
        ExpressionAttributeNames: {
          "#GSI1PK": "GSI1PK",
          "#ItemType": "ItemType",
          "#Id": "Id",
          "#GivenName": "GivenName",
        },
        Limit: 1,
      }),
    );
    const item = Items?.[0] as
      | Pick<UsersDynamoDBSchema, "ItemType" | "Id" | "GivenName">
      | undefined;
    return item?.ItemType === USER_ITEM_TYPE
      ? { id: item.Id, givenName: item.GivenName }
      : undefined;
  }

  async findCognitoSub(userId: ULID): Promise<string | undefined> {
    const { Item } = await this.client.send(
      new GetCommand({
        TableName: this.tableName,
        Key: { PK: userPk(userId), SK: NO_SORT_KEY },
        ProjectionExpression: "#ItemType, #CognitoSub",
        ExpressionAttributeNames: {
          "#ItemType": "ItemType",
          "#CognitoSub": "CognitoSub",
        },
      }),
    );
    const item = Item as
      | Pick<UsersDynamoDBSchema, "ItemType" | "CognitoSub">
      | undefined;
    return item?.ItemType === USER_ITEM_TYPE ? item.CognitoSub : undefined;
  }

  async isConfirmed(cognitoSub: string): Promise<boolean> {
    const { Items } = await this.client.send(
      new QueryCommand({
        TableName: this.tableName,
        IndexName: "GSI2",
        KeyConditionExpression: "#GSI2PK = :gsi2pk",
        ProjectionExpression: "#ItemType, #Confirmed",
        ExpressionAttributeValues: { ":gsi2pk": userCognitoGsi2Pk(cognitoSub) },
        ExpressionAttributeNames: {
          "#GSI2PK": "GSI2PK",
          "#ItemType": "ItemType",
          "#Confirmed": "Confirmed",
        },
        Limit: 1,
      }),
    );

    return (
      Items?.[0]?.ItemType === USER_ITEM_TYPE && Items[0].Confirmed === true
    );
  }
}
