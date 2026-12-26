import { type DynamoDBDocumentClient, GetCommand } from "@aws-sdk/lib-dynamodb";
import type { ULID } from "ulid";
import { accountPk, NO_SORT_KEY, userPk } from "../../../../../dynamodb/keys";
import type {
  OwnerContact,
  IOwnerContacts,
} from "../../../application/ports/owner-contacts.port";

// La cuenta y el usuario los escribe `users`: sólo lo que se usa, con su
// prueba de contrato.
const ACCOUNT_ITEM_TYPE = "ACCOUNT";
const USER_ITEM_TYPE = "USER";

interface AccountItem {
  ItemType: string;
  OwnerUserId?: ULID;
}

interface UserItem {
  ItemType: string;
  Email?: string;
  GivenName?: string;
  FamilyName?: string;
}

export class DynamoDBOwnerContacts implements IOwnerContacts {
  constructor(
    private readonly client: DynamoDBDocumentClient,
    private readonly tableName: string,
  ) {}

  async findOwner(accountId: ULID): Promise<OwnerContact | undefined> {
    const account = await this.get<AccountItem>(accountPk(accountId), [
      "ItemType",
      "OwnerUserId",
    ]);
    if (account?.ItemType !== ACCOUNT_ITEM_TYPE || !account.OwnerUserId) {
      return undefined;
    }
    return this.findUser(account.OwnerUserId);
  }

  async findUser(userId: ULID): Promise<OwnerContact | undefined> {
    const user = await this.get<UserItem>(userPk(userId), [
      "ItemType",
      "Email",
      "GivenName",
      "FamilyName",
    ]);
    if (user?.ItemType !== USER_ITEM_TYPE || !user.Email) return undefined;
    return {
      email: user.Email,
      givenName: user.GivenName ?? null,
      familyName: user.FamilyName ?? null,
    };
  }

  private async get<T>(pk: string, attributes: string[]) {
    const { Item } = await this.client.send(
      new GetCommand({
        TableName: this.tableName,
        Key: { PK: pk, SK: NO_SORT_KEY },
        ProjectionExpression: attributes.map((name) => `#${name}`).join(", "),
        ExpressionAttributeNames: Object.fromEntries(
          attributes.map((name) => [`#${name}`, name]),
        ),
      }),
    );
    return Item as T | undefined;
  }
}
