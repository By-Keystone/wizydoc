import type { DynamoDBDocumentClient } from "@aws-sdk/lib-dynamodb";
import type { ULID } from "ulid";
import { clinicPk, organizationPk } from "../../../../../dynamodb/keys";
import { queryAllPages } from "../../../../../dynamodb/query-all-pages";
import type { IOrganizationClinics } from "../../../application/ports/organization-clinics.port";

const ORGANIZATION_INDEX = "GSI1";
// El ítem lo escribe `organizations`; aquí sólo lo que se lee
// (contracts.test.ts).
const CLINIC_ITEM_TYPE = "CLINIC";

interface OrganizationClinicItem {
  ItemType: string;
  Id: ULID;
  AccountId: ULID;
}

export class DynamoDBOrganizationClinics implements IOrganizationClinics {
  constructor(
    private readonly client: DynamoDBDocumentClient,
    private readonly tableName: string,
  ) {}

  async findClinicIds(accountId: ULID, organizationId: ULID): Promise<ULID[]> {
    const items = await queryAllPages<OrganizationClinicItem>(this.client, {
      TableName: this.tableName,
      IndexName: ORGANIZATION_INDEX,
      KeyConditionExpression:
        "GSI1PK = :organization AND begins_with(GSI1SK, :clinic)",
      ProjectionExpression: "ItemType, Id, AccountId",
      ExpressionAttributeValues: {
        ":organization": organizationPk(organizationId),
        ":clinic": clinicPk(""),
      },
    });
    // La cuenta es la de la membership: una organización de otra cuenta no
    // tiene sedes para este pedido.
    return items
      .filter(
        (item) =>
          item.ItemType === CLINIC_ITEM_TYPE && item.AccountId === accountId,
      )
      .map(({ Id }) => Id);
  }
}
