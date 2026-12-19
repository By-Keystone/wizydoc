import { ConditionalCheckFailedException } from "@aws-sdk/client-dynamodb";
import {
  type DynamoDBDocumentClient,
  GetCommand,
  UpdateCommand,
} from "@aws-sdk/lib-dynamodb";
import type { ULID } from "ulid";
import { membershipSk, userPk } from "../../../../../dynamodb/keys";
import type { IDoctorSpecialties } from "../../../domain/repository/doctor-specialties.repository";
import {
  MEMBERSHIP_ITEM_TYPE,
  type MembershipDynamoDBSchema,
} from "./organization.schema";

const DOCTOR_ROLE = "DOCTOR";

export class DoctorSpecialtiesRepository implements IDoctorSpecialties {
  constructor(
    private readonly client: DynamoDBDocumentClient,
    private readonly tableName: string,
  ) {}

  async find(userId: ULID, clinicId: ULID): Promise<string[] | undefined> {
    const { Item } = await this.client.send(
      new GetCommand({
        TableName: this.tableName,
        Key: { PK: userPk(userId), SK: membershipSk(clinicId) },
        ProjectionExpression: "#ItemType, #Role, #Specialties",
        ExpressionAttributeNames: {
          "#ItemType": "ItemType",
          "#Role": "Role",
          "#Specialties": "Specialties",
        },
      }),
    );
    const membership = Item as
      | Pick<MembershipDynamoDBSchema, "ItemType" | "Role" | "Specialties">
      | undefined;
    if (
      membership?.ItemType !== MEMBERSHIP_ITEM_TYPE ||
      membership.Role !== DOCTOR_ROLE
    ) {
      return undefined;
    }
    return membership.Specialties ?? [];
  }

  async replace(
    userId: ULID,
    clinicId: ULID,
    specialties: string[],
  ): Promise<boolean> {
    try {
      await this.client.send(
        new UpdateCommand({
          TableName: this.tableName,
          Key: { PK: userPk(userId), SK: membershipSk(clinicId) },
          UpdateExpression: "SET #Specialties = :specialties",
          // Sólo sobre la membership `DOCTOR` que ya existe: no crea una.
          ConditionExpression: "#ItemType = :itemType AND #Role = :doctor",
          ExpressionAttributeNames: {
            "#Specialties": "Specialties",
            "#ItemType": "ItemType",
            "#Role": "Role",
          },
          ExpressionAttributeValues: {
            ":specialties": specialties,
            ":itemType": MEMBERSHIP_ITEM_TYPE,
            ":doctor": DOCTOR_ROLE,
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
