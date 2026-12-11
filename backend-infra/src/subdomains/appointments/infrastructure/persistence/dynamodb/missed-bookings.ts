import { TransactionCanceledException } from "@aws-sdk/client-dynamodb";
import {
  type DynamoDBDocumentClient,
  QueryCommand,
  TransactWriteCommand,
} from "@aws-sdk/lib-dynamodb";
import { type ULID, ulid } from "ulid";
import { clinicMonthOf, toWallTime } from "../../../../../clinic-time";
import { toEpochSeconds } from "../../../../../dynamodb/epoch-seconds";
import {
  type MissedBookingSk,
  type MissedBookingsPk,
  type MissedBookingVisitorSk,
  missedBookingSk,
  missedBookingsOfClinicOnPrefix,
  missedBookingsPk,
  missedBookingVisitorSk,
} from "../../../../../dynamodb/keys";
import type {
  IMissedBookings,
  MissedBookingOutcome,
} from "../../../application/ports/missed-bookings.port";
import type { VisitorId } from "../../../domain/visitor-id";

const MISSED_BOOKING_ITEM_TYPE = "MISSED_BOOKING";
const MISSED_BOOKING_VISITOR_ITEM_TYPE = "MISSED_BOOKING_VISITOR";
// La reserva perdida sólo se muestra en el mes de Lima en curso: 32 días
// cubren hasta el fin de cualquier mes, aunque se escriba el día 1.
const RETENTION_DAYS = 32;
// La marca del visitante sólo sirve el día en que se escribe: guardar más
// tiempo un identificador del navegador permitiría seguirlo (Ley 29733).
const VISITOR_RETENTION_DAYS = 2;
const MILLISECONDS_PER_DAY = 24 * 60 * 60 * 1000;
const CONDITION_FAILED = "ConditionalCheckFailed";
const TRANSACTION_CONFLICT = "TransactionConflict";

interface MissedBookingItem {
  PK: MissedBookingsPk;
  SK: MissedBookingSk | MissedBookingVisitorSk;
  ItemType:
    | typeof MISSED_BOOKING_ITEM_TYPE
    | typeof MISSED_BOOKING_VISITOR_ITEM_TYPE;
  AccountId: ULID;
  ClinicId: ULID;
  CreatedAt: string;
  DeleteAfter: number;
}

export class DynamoDBMissedBookings implements IMissedBookings {
  constructor(
    private readonly client: DynamoDBDocumentClient,
    private readonly tableName: string,
  ) {}

  async countForClinicOn(
    accountId: ULID,
    clinicId: ULID,
    at: Date,
  ): Promise<number> {
    // Sólo las reservas perdidas (`n#…`), no las marcas de los visitantes.
    // Como mucho 500 por sede y día: una página de claves alcanza.
    const { Count = 0 } = await this.client.send(
      new QueryCommand({
        TableName: this.tableName,
        KeyConditionExpression: "#PK = :month AND begins_with(#SK, :day)",
        ExpressionAttributeNames: { "#PK": "PK", "#SK": "SK" },
        ExpressionAttributeValues: {
          ":month": missedBookingsPk(accountId, clinicMonthOf(at)),
          ":day": missedBookingsOfClinicOnPrefix(clinicId, toWallTime(at).date),
        },
        Select: "COUNT",
        ConsistentRead: true,
      }),
    );
    return Count;
  }

  async countForAccountIn(accountId: ULID, month: string): Promise<number> {
    // Toda la partición del mes, de todas las sedes (r-5 del PRD): el filtro
    // descarta las marcas de los visitantes, que viven dos días. `COUNT`
    // corta a 1 MB leído, así que se suman las páginas.
    let total = 0;
    let startKey: Record<string, unknown> | undefined;
    do {
      const { Count = 0, LastEvaluatedKey } = await this.client.send(
        new QueryCommand({
          TableName: this.tableName,
          KeyConditionExpression: "#PK = :month",
          FilterExpression: "#ItemType = :itemType",
          ExpressionAttributeNames: { "#PK": "PK", "#ItemType": "ItemType" },
          ExpressionAttributeValues: {
            ":month": missedBookingsPk(accountId, month),
            ":itemType": MISSED_BOOKING_ITEM_TYPE,
          },
          Select: "COUNT",
          // Como las reservas del mes: la tarjeta muestra las dos cifras.
          ConsistentRead: true,
          ExclusiveStartKey: startKey,
        }),
      );
      total += Count;
      startKey = LastEvaluatedKey;
    } while (startKey);
    return total;
  }

  async record({
    accountId,
    clinicId,
    at,
    visitorId,
  }: {
    accountId: ULID;
    clinicId: ULID;
    at: Date;
    visitorId: VisitorId;
  }): Promise<MissedBookingOutcome> {
    const date = toWallTime(at).date;
    const common = {
      PK: missedBookingsPk(accountId, clinicMonthOf(at)),
      AccountId: accountId,
      ClinicId: clinicId,
      CreatedAt: at.toISOString(),
    };
    const deleteAfter = (days: number) =>
      toEpochSeconds(new Date(at.getTime() + days * MILLISECONDS_PER_DAY));
    const items: MissedBookingItem[] = [
      {
        ...common,
        SK: missedBookingVisitorSk(clinicId, date, visitorId),
        ItemType: MISSED_BOOKING_VISITOR_ITEM_TYPE,
        DeleteAfter: deleteAfter(VISITOR_RETENTION_DAYS),
      },
      {
        ...common,
        SK: missedBookingSk(clinicId, date, ulid()),
        ItemType: MISSED_BOOKING_ITEM_TYPE,
        DeleteAfter: deleteAfter(RETENTION_DAYS),
      },
    ];
    try {
      await this.client.send(
        new TransactWriteCommand({
          TransactItems: items.map((Item) => ({
            Put: {
              TableName: this.tableName,
              Item,
              ConditionExpression: "attribute_not_exists(PK)",
            },
          })),
        }),
      );
      return "recorded";
    } catch (error) {
      if (!(error instanceof TransactionCanceledException)) throw error;
      const [visitor] = (error.CancellationReasons ?? []).map(
        ({ Code }) => Code,
      );
      // La reserva perdida tiene un ULID nuevo: sólo la marca puede chocar, y
      // sólo con el mismo visitante (otro pedido suyo, quizá a la vez).
      if (visitor === CONDITION_FAILED || visitor === TRANSACTION_CONFLICT) {
        return "already-counted";
      }
      throw error;
    }
  }
}
