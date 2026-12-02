import "server-only";

import { COOKIE_NAMES } from "@/lib/auth/cookies";
import { cookies, headers } from "next/headers";
import {
  type BackendRequestInit,
  backendRequest,
  forwardedHeaders,
  toBackendError,
} from "./request";

/**
 * Pedido a `backend-infra` desde un Server Component o una server action.
 * Con `session`, manda el ID token de la cookie en `Authorization`, sin
 * `Bearer`: es el contrato del autorizador de Cognito
 * (`backend-infra/docs/spec/session/plan.md`). Lanza `ApiError` si la
 * respuesta no es ok.
 */
export async function backendFetch(
  path: string,
  init: BackendRequestInit & { session?: boolean } = {},
): Promise<Response> {
  const { session = false, ...requestInit } = init;
  const idToken = session
    ? (await cookies()).get(COOKIE_NAMES.idToken)?.value
    : undefined;

  const response = await backendRequest(path, {
    ...requestInit,
    headers: {
      ...forwardedHeaders(await headers()),
      ...(idToken && { authorization: idToken }),
      ...requestInit.headers,
    },
  });

  if (!response.ok) throw await toBackendError(response);
  return response;
}
