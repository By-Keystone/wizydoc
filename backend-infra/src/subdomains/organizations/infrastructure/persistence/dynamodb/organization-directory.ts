import {
  type DynamoDBDocumentClient,
  GetCommand,
  QueryCommand,
} from "@aws-sdk/lib-dynamodb";
import type { ULID } from "ulid";
import {
  clinicPk,
  NO_SORT_KEY,
  organizationPk,
} from "../../../../../dynamodb/keys";
import type {
  ClinicSummary,
  IOrganizationDirectory,
  OrganizationWithClinics,
} from "../../../domain/repository/organization-directory.repository";
import {
  CLINIC_ITEM_TYPE,
  type ClinicDynamoDBSchema,
  ORGANIZATION_ITEM_TYPE,
  type OrganizationDynamoDBSchema,
} from "./organization.schema";

/** GSI1 agrupa bajo `ORG#<id>` las sedes de la organización y sus miembros. */
const ORGANIZATION_INDEX = "GSI1";
const CLINIC_KEY_PREFIX = clinicPk("");

export class OrganizationDirectory implements IOrganizationDirectory {
  constructor(
    private readonly client: DynamoDBDocumentClient,
    private readonly tableName: string,
  ) {}

  async findWithClinics(
    organizationIds: ULID[],
  ): Promise<OrganizationWithClinics[]> {
    const found = await Promise.all(
      organizationIds.map((id) => this.findOne(id)),
    );
    return found.filter(
      (organization): organization is OrganizationWithClinics =>
        organization !== undefined,
    );
  }

  private async findOne(
    organizationId: ULID,
  ): Promise<OrganizationWithClinics | undefined> {
    const [{ Item }, { Items = [] }] = await Promise.all([
      this.client.send(
        new GetCommand({
          TableName: this.tableName,
          Key: { PK: organizationPk(organizationId), SK: NO_SORT_KEY },
          ProjectionExpression: "#ItemType, #Name",
          ExpressionAttributeNames: {
            "#ItemType": "ItemType",
            "#Name": "Name",
          },
          ConsistentRead: true,
        }),
      ),
      // Un índice global no admite lectura consistente: una sede recién creada
      // puede tardar unos milisegundos en aparecer. La app ya tiene su id por
      // la respuesta del POST; esta lista es para cuando vuelve después.
      this.client.send(
        new QueryCommand({
          TableName: this.tableName,
          IndexName: ORGANIZATION_INDEX,
          KeyConditionExpression:
            "#GSI1PK = :organization AND begins_with(#GSI1SK, :clinic)",
          ExpressionAttributeNames: {
            "#GSI1PK": "GSI1PK",
            "#GSI1SK": "GSI1SK",
          },
          ExpressionAttributeValues: {
            ":organization": organizationPk(organizationId),
            ":clinic": CLINIC_KEY_PREFIX,
          },
        }),
      ),
    ]);

    const organization = Item as
      | Pick<OrganizationDynamoDBSchema, "ItemType" | "Name">
      | undefined;
    if (organization?.ItemType !== ORGANIZATION_ITEM_TYPE) return undefined;

    const clinics: ClinicSummary[] = (Items as ClinicDynamoDBSchema[])
      .filter(({ ItemType }) => ItemType === CLINIC_ITEM_TYPE)
      .map(({ Id, Name, Address }) => ({
        id: Id,
        name: Name,
        address: Address,
      }));
    return { id: organizationId, name: organization.Name, clinics };
  }
}
