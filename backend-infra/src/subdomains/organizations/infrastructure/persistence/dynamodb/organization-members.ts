import {
  type DynamoDBDocumentClient,
  GetCommand,
  QueryCommand,
} from "@aws-sdk/lib-dynamodb";
import type { ULID } from "ulid";
import {
  clinicPk,
  membershipSk,
  memberGsi1Sk,
  NO_SORT_KEY,
  organizationPk,
  userEmailGsi1Pk,
  userPk,
} from "../../../../../dynamodb/keys";
import { queryAllPages } from "../../../../../dynamodb/query-all-pages";
import type {
  IOrganizationMembers,
  Member,
  Person,
} from "../../../domain/repository/organization-members.repository";
import {
  MEMBERSHIP_ITEM_TYPE,
  type MembershipDynamoDBSchema,
} from "./organization.schema";

// El usuario lo escribe `users` (y la invitación, `organizations`): aquí sólo
// lo que se muestra de él. La prueba de contrato comprueba que coincide.
const USER_ITEM_TYPE = "USER";
interface PersonItem {
  ItemType: string;
  Id: ULID;
  AccountId: ULID;
  Email: string;
  GivenName?: string;
  FamilyName?: string;
  Phone?: string;
  PasswordPending?: boolean;
}

const MEMBER_INDEX = "GSI1";
const PERSON_ATTRIBUTES = {
  "#ItemType": "ItemType",
  "#Id": "Id",
  "#AccountId": "AccountId",
  "#Email": "Email",
  "#GivenName": "GivenName",
  "#FamilyName": "FamilyName",
  "#Phone": "Phone",
  "#PasswordPending": "PasswordPending",
};
const PERSON_PROJECTION = Object.keys(PERSON_ATTRIBUTES).join(", ");

type MemberItem = Pick<
  MembershipDynamoDBSchema,
  "ItemType" | "UserId" | "ResourceId" | "ResourceType" | "Role" | "Specialties"
>;

const toMember = (item: MemberItem): Member => ({
  userId: item.UserId,
  resourceId: item.ResourceId,
  resourceType: item.ResourceType,
  role: item.Role,
  // Por nombre, como las ordena Railway; se guardan en el orden elegido.
  specialties:
    item.Role === "DOCTOR"
      ? [...(item.Specialties ?? [])].sort((a, b) => a.localeCompare(b, "es"))
      : [],
});

const toPerson = (item: PersonItem): Person => ({
  id: item.Id,
  accountId: item.AccountId,
  email: item.Email,
  name: item.GivenName ?? "",
  lastName: item.FamilyName ?? "",
  phone: item.Phone ?? "",
  passwordPending: item.PasswordPending === true,
});

const isMembership = (item: MemberItem) =>
  item.ItemType === MEMBERSHIP_ITEM_TYPE;

export class DynamoDBOrganizationMembers implements IOrganizationMembers {
  constructor(
    private readonly client: DynamoDBDocumentClient,
    private readonly tableName: string,
  ) {}

  async membersOf({
    type,
    id,
  }: {
    type: Member["resourceType"];
    id: ULID;
  }): Promise<Member[]> {
    const items = await queryAllPages<MemberItem>(this.client, {
      TableName: this.tableName,
      IndexName: MEMBER_INDEX,
      KeyConditionExpression:
        "GSI1PK = :resource AND begins_with(GSI1SK, :member)",
      ExpressionAttributeValues: {
        ":resource": type === "CLINIC" ? clinicPk(id) : organizationPk(id),
        ":member": memberGsi1Sk(""),
      },
    });
    return items.filter(isMembership).map(toMember);
  }

  async findPeople(userIds: readonly ULID[]): Promise<Person[]> {
    // De a uno y en paralelo: los miembros de una cuenta son pocos, y GetItem
    // no deja claves sin procesar como BatchGetItem.
    const found = await Promise.all(
      [...new Set(userIds)].map(async (userId) => {
        const { Item } = await this.client.send(
          new GetCommand({
            TableName: this.tableName,
            Key: { PK: userPk(userId), SK: NO_SORT_KEY },
            ProjectionExpression: PERSON_PROJECTION,
            ExpressionAttributeNames: PERSON_ATTRIBUTES,
          }),
        );
        return Item as PersonItem | undefined;
      }),
    );
    return found
      .filter((item): item is PersonItem => item?.ItemType === USER_ITEM_TYPE)
      .map(toPerson);
  }

  async findPersonByEmail(email: string): Promise<Person | undefined> {
    const { Items = [] } = await this.client.send(
      new QueryCommand({
        TableName: this.tableName,
        IndexName: MEMBER_INDEX,
        KeyConditionExpression: "GSI1PK = :email",
        ProjectionExpression: PERSON_PROJECTION,
        ExpressionAttributeNames: PERSON_ATTRIBUTES,
        ExpressionAttributeValues: { ":email": userEmailGsi1Pk(email) },
      }),
    );
    const item = (Items as PersonItem[]).find(
      ({ ItemType }) => ItemType === USER_ITEM_TYPE,
    );
    return item && toPerson(item);
  }

  async membershipsOf(userId: ULID): Promise<Member[]> {
    const items = await queryAllPages<MemberItem>(this.client, {
      TableName: this.tableName,
      KeyConditionExpression: "PK = :user AND begins_with(SK, :membership)",
      ExpressionAttributeValues: {
        ":user": userPk(userId),
        ":membership": membershipSk(""),
      },
    });
    return items.filter(isMembership).map(toMember);
  }
}
