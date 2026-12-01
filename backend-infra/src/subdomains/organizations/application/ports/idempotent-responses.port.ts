import type { IdempotentResponse } from "../../../../idempotency/idempotency-records";

export interface IIdempotentResponses {
  findResponse(key: string, now: Date): Promise<IdempotentResponse | undefined>;
}
