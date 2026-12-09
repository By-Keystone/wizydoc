import {
  type DynamoDBDocumentClient,
  GetCommand,
  QueryCommand,
} from "@aws-sdk/lib-dynamodb";
import type { ULID } from "ulid";
import {
  accountPk,
  clinicPk,
  memberGsi1Sk,
  NO_SORT_KEY,
  organizationPk,
} from "../../../../../dynamodb/keys";
import { queryAllPages } from "../../../../../dynamodb/query-all-pages";
import type {
  ClinicInOrganization,
  ClinicSummary,
  IOrganizationDirectory,
  OrganizationName,
  OrganizationWithClinics,
} from "../../../domain/repository/organization-directory.repository";
import {
  CLINIC_ITEM_TYPE,
  type ClinicDynamoDBSchema,
  MEMBERSHIP_ITEM_TYPE,
  type MembershipDynamoDBSchema,
  ORGANIZATION_ITEM_TYPE,
  type OrganizationDynamoDBSchema,
} from "./organization.schema";

/**
 * GSI1 agrupa bajo `ORG#<id>` las sedes de la organización y sus miembros,
 * bajo `CLINIC#<id>` los miembros de la sede, y bajo `ACCOUNT#<id>` las
 * organizaciones de la cuenta.
 */
const ORGANIZATION_INDEX = "GSI1";
const CLINIC_KEY_PREFIX = clinicPk("");
const ORGANIZATION_KEY_PREFIX = organizationPk("");
const MEMBER_KEY_PREFIX = memberGsi1Sk("");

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

  async findClinics(clinicIds: ULID[]): Promise<ClinicInOrganization[]> {
    const found = await Promise.all(
      clinicIds.map((id) => this.getItem<ClinicDynamoDBSchema>(clinicPk(id))),
    );
    return found.flatMap((clinic) =>
      clinic?.ItemType === CLINIC_ITEM_TYPE
        ? [
            {
              id: clinic.Id,
              name: clinic.Name,
              address: clinic.Address,
              organizationId: clinic.OrganizationId,
            },
          ]
        : [],
    );
  }

  async findOrganizationNames(
    organizationIds: ULID[],
  ): Promise<OrganizationName[]> {
    const found = await Promise.all(
      organizationIds.map((id) =>
        this.getItem<OrganizationDynamoDBSchema>(organizationPk(id)),
      ),
    );
    return found.flatMap((organization) =>
      organization?.ItemType === ORGANIZATION_ITEM_TYPE
        ? [{ id: organization.Id, name: organization.Name }]
        : [],
    );
  }

  async hasOrganizations(accountId: ULID): Promise<boolean> {
    const { Items = [] } = await this.client.send(
      new QueryCommand({
        TableName: this.tableName,
        IndexName: ORGANIZATION_INDEX,
        KeyConditionExpression:
          "#GSI1PK = :account AND begins_with(#GSI1SK, :organization)",
        ExpressionAttributeNames: { "#GSI1PK": "GSI1PK", "#GSI1SK": "GSI1SK" },
        ExpressionAttributeValues: {
          ":account": accountPk(accountId),
          ":organization": ORGANIZATION_KEY_PREFIX,
        },
        Limit: 1,
      }),
    );
    return Items.length > 0;
  }

  async findClinicIds(organizationId: ULID): Promise<ULID[]> {
    const items = await queryAllPages<
      Pick<ClinicDynamoDBSchema, "ItemType" | "Id">
    >(this.client, {
      TableName: this.tableName,
      IndexName: ORGANIZATION_INDEX,
      KeyConditionExpression:
        "#GSI1PK = :organization AND begins_with(#GSI1SK, :clinic)",
      ProjectionExpression: "#ItemType, #Id",
      ExpressionAttributeNames: {
        "#GSI1PK": "GSI1PK",
        "#GSI1SK": "GSI1SK",
        "#ItemType": "ItemType",
        "#Id": "Id",
      },
      ExpressionAttributeValues: {
        ":organization": organizationPk(organizationId),
        ":clinic": CLINIC_KEY_PREFIX,
      },
    });
    return items
      .filter(({ ItemType }) => ItemType === CLINIC_ITEM_TYPE)
      .map(({ Id }) => Id);
  }

  async findDirectDoctorIds(clinicId: ULID): Promise<ULID[]> {
    // Bajo `CLINIC#<id>` sólo están las memberships directas de la sede: el
    // rol heredado de la organización vive bajo `ORG#<id>`.
    const items = await queryAllPages<
      Pick<MembershipDynamoDBSchema, "ItemType" | "UserId" | "Role">
    >(this.client, {
      TableName: this.tableName,
      IndexName: ORGANIZATION_INDEX,
      KeyConditionExpression:
        "#GSI1PK = :clinic AND begins_with(#GSI1SK, :member)",
      ProjectionExpression: "#ItemType, #UserId, #Role",
      ExpressionAttributeNames: {
        "#GSI1PK": "GSI1PK",
        "#GSI1SK": "GSI1SK",
        "#ItemType": "ItemType",
        "#UserId": "UserId",
        "#Role": "Role",
      },
      ExpressionAttributeValues: {
        ":clinic": clinicPk(clinicId),
        ":member": MEMBER_KEY_PREFIX,
      },
    });
    return items
      .filter(
        ({ ItemType, Role }) =>
          ItemType === MEMBERSHIP_ITEM_TYPE && Role === "DOCTOR",
      )
      .map(({ UserId }) => UserId);
  }

  private async getItem<Item>(pk: string): Promise<Item | undefined> {
    const { Item } = await this.client.send(
      new GetCommand({
        TableName: this.tableName,
        Key: { PK: pk, SK: NO_SORT_KEY },
        ConsistentRead: true,
      }),
    );
    return Item as Item | undefined;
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
