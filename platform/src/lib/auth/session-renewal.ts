import { backendRequest, forwardedHeaders } from "@/lib/api/backend/request";
import {
  type RenewedTokens,
  renewedTokensSchema,
} from "@/lib/api/backend/tokens";

const UNAUTHORIZED = 401;

export type SessionRenewal =
  | { status: "renewed"; tokens: RenewedTokens }
  // El refresh token venció o se revocó: hay que volver a iniciar sesión.
  | { status: "expired" }
  // Cualquier otro fallo (5xx, sin red, respuesta inesperada): el refresh
  // token puede seguir sirviendo, así que no se borra.
  | { status: "failed" };

/** La usa el middleware, que no tiene `next/headers`. */
export async function renewSession(
  refreshToken: string,
  incoming: Headers,
): Promise<SessionRenewal> {
  try {
    const response = await backendRequest("/api/auth/token/refresh", {
      method: "POST",
      body: { refreshToken },
      headers: forwardedHeaders(incoming),
    });
    if (response.status === UNAUTHORIZED) return { status: "expired" };
    if (!response.ok) return { status: "failed" };

    const tokens = renewedTokensSchema.safeParse(await response.json());
    return tokens.success
      ? { status: "renewed", tokens: tokens.data }
      : { status: "failed" };
  } catch {
    return { status: "failed" };
  }
}
