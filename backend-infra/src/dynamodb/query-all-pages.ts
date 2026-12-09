import {
  type DynamoDBDocumentClient,
  QueryCommand,
  type QueryCommandInput,
  type QueryCommandOutput,
} from "@aws-sdk/lib-dynamodb";

/**
 * Todos los ítems de una consulta, página por página. Para quien cuenta o
 * resume: con una página de menos, el número sale mal sin ningún error.
 */
export const queryAllPages = async <Item>(
  client: DynamoDBDocumentClient,
  input: Omit<QueryCommandInput, "ExclusiveStartKey">,
): Promise<Item[]> => {
  const items: Item[] = [];
  let startKey: QueryCommandOutput["LastEvaluatedKey"];
  do {
    const { Items = [], LastEvaluatedKey } = await client.send(
      new QueryCommand({
        ...input,
        ...(startKey ? { ExclusiveStartKey: startKey } : {}),
      }),
    );
    items.push(...(Items as Item[]));
    startKey = LastEvaluatedKey;
  } while (startKey);
  return items;
};
