import { createHash, randomBytes } from "node:crypto";
import type { ULID } from "ulid";

const SECRET_BYTES = 32;
const SEPARATOR = ".";
const MILLISECONDS_PER_MINUTE = 60 * 1000;

/**
 * El link dura un día, como en Railway (docs/spec/user-invitations). La
 * plantilla `user-invitation` lo dice: si cambia, cambia también ella.
 */
export const INVITATION_LIFETIME_MINUTES = 24 * 60;
/**
 * Un correo cada 5 minutos por persona: al asignarla a varias sedes sale uno
 * solo, como en Railway.
 */
export const INVITATION_COOLDOWN_MINUTES = 5;

/** La invitación de una persona, como se guarda y como la pide el correo. */
export interface Invitation {
  userId: ULID;
  /** `<userId>.<secreto>`: va sólo en el correo, nunca a la tabla ni a los logs. */
  token: string;
  secretHash: string;
  /** La sede u organización del correo, para la página del link. */
  resourceName: string;
  invitedBy: ULID;
  issuedAt: Date;
  expiresAt: Date;
}

export const hashInvitationSecret = (secret: string): string =>
  createHash("sha256").update(secret).digest("hex");

export const createInvitation = (
  {
    userId,
    resourceName,
    invitedBy,
  }: { userId: ULID; resourceName: string; invitedBy: ULID },
  now = new Date(),
): Invitation => {
  const secret = randomBytes(SECRET_BYTES).toString("base64url");
  return {
    userId,
    token: `${userId}${SEPARATOR}${secret}`,
    secretHash: hashInvitationSecret(secret),
    resourceName,
    invitedBy,
    issuedAt: now,
    expiresAt: new Date(
      now.getTime() + INVITATION_LIFETIME_MINUTES * MILLISECONDS_PER_MINUTE,
    ),
  };
};

/** Desde cuándo se puede mandar otro correo a esa persona. */
export const invitationCooldownStart = (now: Date): Date =>
  new Date(
    now.getTime() - INVITATION_COOLDOWN_MINUTES * MILLISECONDS_PER_MINUTE,
  );
