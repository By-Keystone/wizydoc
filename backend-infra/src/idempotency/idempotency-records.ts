import { type DynamoDBDocumentClient, GetCommand } from "@aws-sdk/lib-dynamodb";
import { toEpochSeconds } from "../dynamodb/epoch-seconds";
import { idempotencyPk, NO_SORT_KEY } from "../dynamodb/keys";

export const IDEMPOTENCY_ITEM_TYPE = "IDEMPOTENCY";
export const IDEMPOTENCY_WINDOW_SECONDS = 24 * 60 * 60;

/** Sólo ids: el registro no guarda datos personales. */
export type IdempotentResponse = Record<string, string>;

/**
 * El ítem que marca el pedido como atendido, para la misma transacción que
 * escribe lo que el pedido crea: si la transacción falla, tampoco queda.
 */
export const idempotencyRecordPut = (
  tableName: string,
  key: string,
  response: IdempotentResponse,
  now: Date,
) => ({
  Put: {
    TableName: tableName,
    Item: {
      PK: idempotencyPk(key),
      SK: NO_SORT_KEY,
      ItemType: IDEMPOTENCY_ITEM_TYPE,
      Response: response,
      DeleteAfter: toEpochSeconds(now) + IDEMPOTENCY_WINDOW_SECONDS,
    },
    // DynamoDB borra los vencidos con hasta dos días de retraso: uno vencido
    // que todavía está no cuenta.
    ConditionExpression: "attribute_not_exists(PK) OR #DeleteAfter < :now",
    ExpressionAttributeNames: { "#DeleteAfter": "DeleteAfter" },
    ExpressionAttributeValues: { ":now": toEpochSeconds(now) },
  },
});

export class IdempotencyRecords {
  constructor(
    private readonly client: DynamoDBDocumentClient,
    private readonly tableName: string,
  ) {}

  // La respuesta del pedido ya atendido, si sigue vigente. Lectura consistente:
  // el pedido que acaba de chocar con él tiene que verlo.
  async findResponse(
    key: string,
    now: Date,
  ): Promise<IdempotentResponse | undefined> {
    const { Item } = await this.client.send(
      new GetCommand({
        TableName: this.tableName,
        Key: { PK: idempotencyPk(key), SK: NO_SORT_KEY },
        ConsistentRead: true,
      }),
    );
    if (Item?.ItemType !== IDEMPOTENCY_ITEM_TYPE) return undefined;
    if (Item.DeleteAfter < toEpochSeconds(now)) return undefined;
    return Item.Response as IdempotentResponse;
  }
}
