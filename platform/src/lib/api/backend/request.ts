import { ApiError } from "@/lib/api/errors";
import { patientIp } from "./patient-ip";

// Sin `server-only` ni `next/headers` a propósito: el middleware también lo
// usa para renovar la sesión, y ahí no existen. Igual sólo corre en el
// servidor de platform: la clave de API no puede llegar al navegador.

// La IP y el agente del navegador, para que los límites por IP del backend
// cuenten a cada persona y no al servidor de platform. La IP sólo si es una IP
// (`patientIp`).
export function forwardedHeaders(incoming: Headers): Record<string, string> {
  const forwarded: Record<string, string> = {};
  const ip = patientIp(incoming.get("x-real-ip") ?? "");
  if (ip) forwarded["x-real-ip"] = ip;
  const userAgent = incoming.get("user-agent");
  if (userAgent) forwarded["user-agent"] = userAgent;
  return forwarded;
}

export interface BackendRequestInit {
  method?: "GET" | "POST" | "PUT" | "PATCH";
  body?: object;
  headers?: Record<string, string>;
}

export async function backendRequest(
  path: string,
  { method = "GET", body, headers = {} }: BackendRequestInit = {},
): Promise<Response> {
  return fetch(`${process.env.BACKEND_API_URL}${path}`, {
    method,
    cache: "no-store",
    headers: {
      ...(body && { "content-type": "application/json" }),
      "x-api-key": process.env.BACKEND_API_KEY ?? "",
      ...headers,
    },
    ...(body && { body: JSON.stringify(body) }),
  });
}

// El gateway responde por su cuenta, en inglés, a una clave inválida o al
// límite de uso; quien muestre el mensaje decide qué hacer con él según el
// código, como en el registro (D-7 de registro-con-codigo).
export async function toBackendError(response: Response): Promise<ApiError> {
  const payload = await response.json().catch(() => null);
  const message = typeof payload?.message === "string" ? payload.message : "";
  // `BOOKING_CLOSED` al reservar: el portal lo distingue por el código.
  const code = typeof payload?.code === "string" ? payload.code : undefined;
  return new ApiError(response.status, message, code);
}
