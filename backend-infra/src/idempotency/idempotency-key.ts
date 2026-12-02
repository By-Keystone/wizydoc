import { createHash } from "node:crypto";

// La clave sale del contenido del pedido y la calcula el backend: la app no
// manda nada extra y la regla vive en un solo lugar
// (docs/spec/onboarding-by-subdomain/plan.md, «La idempotencia»).

export interface IdempotencyScope {
  route: string;
  accountId: string;
  userId: string;
}

// JSON con las claves ordenadas: el mismo pedido da el mismo texto aunque la
// app mande los campos en otro orden.
const canonicalJson = (value: unknown): string => {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value !== null && typeof value === "object") {
    const entries = Object.entries(value)
      .filter(([, entry]) => entry !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([key, entry]) => `${JSON.stringify(key)}:${canonicalJson(entry)}`);
    return `{${entries.join(",")}}`;
  }
  return JSON.stringify(value);
};

/**
 * La clave de un pedido: el SHA-256 de la ruta, la cuenta, el usuario y la
 * entrada ya validada (recortada), así un espacio de más no la cambia.
 */
export const idempotencyKey = (
  scope: IdempotencyScope,
  validatedInput: unknown,
): string =>
  createHash("sha256")
    .update(canonicalJson({ ...scope, input: validatedInput }))
    .digest("hex");
