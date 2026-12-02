import { TransactionCanceledException } from "@aws-sdk/client-dynamodb";
import {
  type DynamoDBDocumentClient,
  TransactWriteCommand,
} from "@aws-sdk/lib-dynamodb";
import { isLostRace } from "../../../../../dynamodb/lost-race";
import { idempotencyRecordPut } from "../../../../../idempotency/idempotency-records";
import type {
  CreateAccountOrganizationOutcome,
  CreateOrganizationOutcome,
  IOrganizations,
} from "../../../domain/repository/organization.repository";
import type {
  AccountOrganization,
  OwnerOrganization,
} from "../../../domain/organization.entity";
import {
  fromClinicToDynamo,
  fromMembershipToDynamo,
  fromOrganizationNameToDynamo,
  fromOrganizationToDynamo,
} from "./organization.mappers";

const CONDITION_FAILED = "ConditionalCheckFailed";
const TRANSACTION_CONFLICT = "TransactionConflict";

const cancellationCodes = (error: unknown): (string | undefined)[] =>
  error instanceof TransactionCanceledException
    ? (error.CancellationReasons ?? []).map(({ Code }) => Code)
    : [];

export class OrganizationRepository implements IOrganizations {
  constructor(
    private readonly client: DynamoDBDocumentClient,
    private readonly tableName: string,
  ) {}

  // Los ids son ULID nuevos, pero `attribute_not_exists` evita pisar un ítem
  // si alguna vez se repitieran. En el ítem del nombre, la condición es la
  // regla del nombre único en la cuenta.
  private put(Item: object) {
    return {
      Put: {
        TableName: this.tableName,
        Item,
        ConditionExpression: "attribute_not_exists(PK)",
      },
    };
  }

  async createOwnerOrganization(
    { organization, clinic, memberships }: OwnerOrganization,
    { key, now }: { key: string; now: Date },
  ): Promise<CreateOrganizationOutcome> {
    const transactItems = [
      this.put(fromOrganizationToDynamo(organization)),
      this.put(fromClinicToDynamo(clinic)),
      ...memberships.map((membership) =>
        this.put(fromMembershipToDynamo(membership)),
      ),
      this.put(fromOrganizationNameToDynamo(organization)),
      // El registro del pedido va último: así su motivo de cancelación se
      // encuentra siempre en el mismo lugar.
      idempotencyRecordPut(
        this.tableName,
        key,
        { organizationId: organization.id, clinicId: clinic.id },
        now,
      ),
    ];
    const nameIndex = transactItems.length - 2;
    const idempotencyIndex = transactItems.length - 1;

    try {
      await this.client.send(
        new TransactWriteCommand({ TransactItems: transactItems }),
      );
      return "created";
    } catch (error) {
      if (!isLostRace(error)) throw error;
      const codes = cancellationCodes(error);
      // Un pedido idéntico ya atendido también choca con su propio nombre: la
      // idempotencia se revisa primero (docs/spec/workspace-selection/spec.md).
      if (codes[idempotencyIndex] === CONDITION_FAILED) return "repeated";
      if (codes[nameIndex] === CONDITION_FAILED) return "name-taken";
      return "in-flight";
    }
  }

  async createAccountOrganization({
    organization,
    membership,
  }: AccountOrganization): Promise<CreateAccountOrganizationOutcome> {
    const transactItems = [
      this.put(fromOrganizationToDynamo(organization)),
      this.put(fromMembershipToDynamo(membership)),
      this.put(fromOrganizationNameToDynamo(organization)),
    ];
    const nameIndex = transactItems.length - 1;

    try {
      await this.client.send(
        new TransactWriteCommand({ TransactItems: transactItems }),
      );
      return "created";
    } catch (error) {
      // Con un doble clic, el pedido que pierde choca con el nombre que el otro
      // está escribiendo (TransactionConflict): también es un nombre tomado.
      const nameCode = cancellationCodes(error)[nameIndex];
      if (nameCode === CONDITION_FAILED || nameCode === TRANSACTION_CONFLICT) {
        return "name-taken";
      }
      throw error;
    }
  }
}
