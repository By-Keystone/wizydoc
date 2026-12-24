import { ConditionalCheckFailedException } from "@aws-sdk/client-dynamodb";
import {
  type DynamoDBDocumentClient,
  UpdateCommand,
} from "@aws-sdk/lib-dynamodb";
import type { ULID } from "ulid";
import { clinicPk, NO_SORT_KEY } from "../../../../../dynamodb/keys";
import type { IClinicPhones } from "../../../domain/repository/clinic-phones.repository";
import { CLINIC_ITEM_TYPE } from "./organization.schema";

export class ClinicPhonesRepository implements IClinicPhones {
  constructor(
    private readonly client: DynamoDBDocumentClient,
    private readonly tableName: string,
  ) {}

  async save(
    accountId: ULID,
    clinicId: ULID,
    phone: string | null,
  ): Promise<boolean> {
    try {
      await this.client.send(
        new UpdateCommand({
          TableName: this.tableName,
          Key: { PK: clinicPk(clinicId), SK: NO_SORT_KEY },
          // Sin número, el atributo se quita: los lectores lo toman como `null`.
          UpdateExpression: phone ? "SET #Phone = :phone" : "REMOVE #Phone",
          // Sólo sobre la sede que ya existe y es de la cuenta: no crea un
          // ítem ni escribe en otra cuenta.
          ConditionExpression:
            "#ItemType = :itemType AND #AccountId = :accountId",
          ExpressionAttributeNames: {
            "#Phone": "Phone",
            "#ItemType": "ItemType",
            "#AccountId": "AccountId",
          },
          ExpressionAttributeValues: {
            ":itemType": CLINIC_ITEM_TYPE,
            ":accountId": accountId,
            ...(phone && { ":phone": phone }),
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
