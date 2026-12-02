import {
  type DynamoDBDocumentClient,
  GetCommand,
  UpdateCommand,
} from "@aws-sdk/lib-dynamodb";
import type { ULID } from "ulid";
import { NO_SORT_KEY, userPk } from "../../../../../dynamodb/keys";
import type { IUserProfiles } from "../../../domain/repository/user-profile.repository";
import type { PersonalData } from "../../../domain/user.entity";
import type { UsersDynamoDBSchema } from "./user.schema";

type PersonalDataAttributes = Pick<
  UsersDynamoDBSchema,
  "GivenName" | "FamilyName" | "Phone" | "Treatment"
>;

export class UserProfileRepository implements IUserProfiles {
  constructor(
    private readonly client: DynamoDBDocumentClient,
    private readonly tableName: string,
  ) {}

  async savePersonalData(
    userId: ULID,
    { givenName, familyName, phone, treatment }: PersonalData,
  ): Promise<void> {
    await this.client.send(
      new UpdateCommand({
        TableName: this.tableName,
        Key: { PK: userPk(userId), SK: NO_SORT_KEY },
        UpdateExpression:
          "SET #GivenName = :givenName, #FamilyName = :familyName, #Phone = :phone, #Treatment = :treatment",
        // Sólo sobre un usuario que existe: sin la condición, un id equivocado
        // crearía un ítem con nada más que los datos personales.
        ConditionExpression: "attribute_exists(PK)",
        ExpressionAttributeNames: {
          "#GivenName": "GivenName",
          "#FamilyName": "FamilyName",
          "#Phone": "Phone",
          "#Treatment": "Treatment",
        },
        ExpressionAttributeValues: {
          ":givenName": givenName,
          ":familyName": familyName,
          ":phone": phone,
          ":treatment": treatment,
        },
      }),
    );
  }

  async findPersonalData(userId: ULID): Promise<Partial<PersonalData>> {
    const { Item } = await this.client.send(
      new GetCommand({
        TableName: this.tableName,
        Key: { PK: userPk(userId), SK: NO_SORT_KEY },
        ProjectionExpression: "#GivenName, #FamilyName, #Phone, #Treatment",
        ExpressionAttributeNames: {
          "#GivenName": "GivenName",
          "#FamilyName": "FamilyName",
          "#Phone": "Phone",
          "#Treatment": "Treatment",
        },
        // Para que GET /api/me vea los datos recién guardados.
        ConsistentRead: true,
      }),
    );

    const { GivenName, FamilyName, Phone, Treatment } = (Item ??
      {}) as PersonalDataAttributes;
    return {
      givenName: GivenName,
      familyName: FamilyName,
      phone: Phone,
      treatment: Treatment,
    };
  }

  async completeOnboarding(userId: ULID, completedAt: Date): Promise<void> {
    await this.client.send(
      new UpdateCommand({
        TableName: this.tableName,
        Key: { PK: userPk(userId), SK: NO_SORT_KEY },
        // Terminar dos veces no cambia la fecha.
        UpdateExpression:
          "SET #OnboardingCompletedAt = if_not_exists(#OnboardingCompletedAt, :completedAt)",
        ConditionExpression: "attribute_exists(PK)",
        ExpressionAttributeNames: {
          "#OnboardingCompletedAt": "OnboardingCompletedAt",
        },
        ExpressionAttributeValues: {
          ":completedAt": completedAt.toISOString(),
        },
      }),
    );
  }
}
