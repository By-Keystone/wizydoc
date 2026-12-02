import { TransactionCanceledException } from "@aws-sdk/client-dynamodb";
import {
  type DynamoDBDocumentClient,
  TransactWriteCommand,
} from "@aws-sdk/lib-dynamodb";
import { isLostRace } from "../../../../../dynamodb/lost-race";
import { idempotencyRecordPut } from "../../../../../idempotency/idempotency-records";
import type {
  CreateOrganizationOutcome,
  IOrganizations,
} from "../../../domain/repository/organization.repository";
import type { OwnerOrganization } from "../../../domain/organization.entity";
import {
  fromClinicToDynamo,
  fromMembershipToDynamo,
  fromOrganizationToDynamo,
} from "./organization.mappers";

// El registro del pedido va último en la transacción: así su motivo de
// cancelación se encuentra siempre en el mismo lugar.
const IDEMPOTENCY_RECORD_INDEX = 4;

export class OrganizationRepository implements IOrganizations {
  constructor(
    private readonly client: DynamoDBDocumentClient,
    private readonly tableName: string,
  ) {}

  async createOwnerOrganization(
    { organization, clinic, memberships }: OwnerOrganization,
    { key, now }: { key: string; now: Date },
  ): Promise<CreateOrganizationOutcome> {
    // Los ids son ULID nuevos, pero `attribute_not_exists` evita pisar un ítem
    // si alguna vez se repitieran.
    const put = (Item: object) => ({
      Put: {
        TableName: this.tableName,
        Item,
        ConditionExpression: "attribute_not_exists(PK)",
      },
    });

    try {
      await this.client.send(
        new TransactWriteCommand({
          TransactItems: [
            put(fromOrganizationToDynamo(organization)),
            put(fromClinicToDynamo(clinic)),
            ...memberships.map((membership) =>
              put(fromMembershipToDynamo(membership)),
            ),
            idempotencyRecordPut(
              this.tableName,
              key,
              { organizationId: organization.id, clinicId: clinic.id },
              now,
            ),
          ],
        }),
      );
      return "created";
    } catch (error) {
      if (!isLostRace(error)) throw error;
      const reasons =
        error instanceof TransactionCanceledException
          ? (error.CancellationReasons ?? [])
          : [];
      return reasons[IDEMPOTENCY_RECORD_INDEX]?.Code ===
        "ConditionalCheckFailed"
        ? "repeated"
        : "in-flight";
    }
  }
}
