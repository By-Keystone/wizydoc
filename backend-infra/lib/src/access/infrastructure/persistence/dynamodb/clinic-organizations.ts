import { type DynamoDBDocumentClient, GetCommand } from "@aws-sdk/lib-dynamodb";
import type { ULID } from "ulid";
import type { IClinicOrganizations } from "../../../application/ports/clinic-organizations.port";

// Sólo lo que la policy lee del ítem de la sede. El ítem completo lo declara el
// módulo que lo escribe; el contrato entre los dos es la clave de la tabla.
const CLINIC_ITEM_TYPE = "CLINIC";

interface ClinicOrganizationItem {
  ItemType: string;
  OrganizationId: ULID;
}

export class DynamoDBClinicOrganizations implements IClinicOrganizations {
  constructor(
    private readonly client: DynamoDBDocumentClient,
    private readonly tableName: string,
  ) {}

  async findOrganizationId(clinicId: ULID): Promise<ULID | undefined> {
    const { Item } = await this.client.send(
      new GetCommand({
        TableName: this.tableName,
        Key: { PK: `CLINIC#${clinicId}`, SK: "!" },
        ProjectionExpression: "#ItemType, #OrganizationId",
        ExpressionAttributeNames: {
          "#ItemType": "ItemType",
          "#OrganizationId": "OrganizationId",
        },
        ConsistentRead: true,
      }),
    );

    const clinicItem = Item as ClinicOrganizationItem | undefined;
    if (clinicItem?.ItemType !== CLINIC_ITEM_TYPE) return undefined;
    return clinicItem.OrganizationId;
  }
}
