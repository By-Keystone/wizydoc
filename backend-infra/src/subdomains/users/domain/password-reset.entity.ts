import { createHash, randomBytes } from "node:crypto";
import type { ULID } from "ulid";
import { z } from "zod";

const SECRET_BYTES = 32;
const LIFETIME_MINUTES = 60;
const MILLISECONDS_PER_MINUTE = 60 * 1000;
const SEPARATOR = ".";
const SECRET_SHAPE = /^[A-Za-z0-9_-]{43}$/;

/** El enlace de recuperación, como lo pide el correo (docs/spec/password-reset). */
export interface PasswordReset {
  userId: ULID;
  /** `<userId>.<secreto>`: va sólo en el correo, nunca a la tabla ni a los logs. */
  token: string;
  secretHash: string;
  createdAt: Date;
  expiresAt: Date;
}

export const PASSWORD_RESET_LIFETIME_MINUTES = LIFETIME_MINUTES;
/**
 * Como mucho un enlace por minuto por cuenta: así nadie llena la bandeja de
 * otra persona rotando IPs, ni le invalida cada enlace antes de que lo abra.
 */
export const PASSWORD_RESET_COOLDOWN_SECONDS = 60;

const hashSecret = (secret: string): string =>
  createHash("sha256").update(secret).digest("hex");

export const createPasswordReset = (
  userId: ULID,
  now = new Date(),
): PasswordReset => {
  const secret = randomBytes(SECRET_BYTES).toString("base64url");
  return {
    userId,
    token: `${userId}${SEPARATOR}${secret}`,
    secretHash: hashSecret(secret),
    createdAt: now,
    expiresAt: new Date(
      now.getTime() + LIFETIME_MINUTES * MILLISECONDS_PER_MINUTE,
    ),
  };
};

/**
 * El usuario y el hash del secreto de un token, o `undefined` si no tiene la
 * forma de uno: así un token inventado no llega a la tabla.
 */
export const readPasswordResetToken = (
  token: string,
): { userId: ULID; secretHash: string } | undefined => {
  const [userId, secret, ...rest] = token.split(SEPARATOR);
  if (rest.length > 0 || !userId || !secret) return undefined;
  if (!z.ulid().safeParse(userId).success || !SECRET_SHAPE.test(secret)) {
    return undefined;
  }
  return { userId: userId as ULID, secretHash: hashSecret(secret) };
};
