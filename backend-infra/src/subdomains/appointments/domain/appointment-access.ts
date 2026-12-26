import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import type { ULID } from "ulid";
import { z } from "zod";

// El link de autogestión (docs/spec/appointment-self-management): el token es
// `<id de la cita>.<32 bytes al azar>`. Se guarda sólo el hash del secreto.

const SECRET_BYTES = 32;
const SEPARATOR = ".";
const SECRET_SHAPE = /^[A-Za-z0-9_-]{43}$/;

const hashSecret = (secret: string): string =>
  createHash("sha256").update(secret).digest("hex");

/** El secreto de una cita nueva y su hash, antes de saber su id. */
export const createAccessSecret = (): {
  secret: string;
  secretHash: string;
} => {
  const secret = randomBytes(SECRET_BYTES).toString("base64url");
  return { secret, secretHash: hashSecret(secret) };
};

export const accessTokenOf = (appointmentId: ULID, secret: string): string =>
  `${appointmentId}${SEPARATOR}${secret}`;

/**
 * La cita y el hash del secreto de un token, o `undefined` si no tiene la
 * forma de uno: así un token inventado no llega a la tabla.
 */
export const readAccessToken = (
  token: unknown,
): { appointmentId: ULID; secretHash: string } | undefined => {
  if (typeof token !== "string") return undefined;
  const [appointmentId, secret, ...rest] = token.split(SEPARATOR);
  if (rest.length > 0 || !appointmentId || !secret) return undefined;
  if (!z.ulid().safeParse(appointmentId).success) return undefined;
  if (!SECRET_SHAPE.test(secret)) return undefined;
  return {
    appointmentId: appointmentId as ULID,
    secretHash: hashSecret(secret),
  };
};

/** Compara los hash en tiempo constante: se leen de la tabla, no de una condición. */
export const matchesSecretHash = (
  stored: string | undefined,
  received: string,
): boolean => {
  if (!stored || stored.length !== received.length) return false;
  return timingSafeEqual(Buffer.from(stored), Buffer.from(received));
};
