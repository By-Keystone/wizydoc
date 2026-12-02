import type { RenewedTokens } from "@/lib/api/backend/tokens";
import { COOKIE_NAMES } from "./cookies";

// Sin `server-only` ni `next/headers`: lo usan tanto las server actions
// (`cookies()`) como el middleware (`NextResponse.cookies`), que comparten
// esta forma de escribir cookies.
interface CookieWriter {
  set(
    name: string,
    value: string,
    options: {
      httpOnly: boolean;
      secure: boolean;
      sameSite: "lax";
      path: string;
      maxAge: number;
    },
  ): unknown;
  delete(name: string): unknown;
}

// La vigencia del app client `wizydoc-platform` (REFRESH_TOKEN_VALIDITY de
// backend-infra): 15 días desde el inicio de sesión, sin rotación.
const REFRESH_TOKEN_LIFETIME_SECONDS = 15 * 86_400;

// La cookie del ID token vence un minuto antes que el token, para que el
// middleware lo renueve antes de que un pedido llegue al backend con un token
// a punto de vencer (D-2 de docs/features/sesion-cognito/plan.md).
const ID_TOKEN_RENEWAL_MARGIN_SECONDS = 60;

const SESSION_COOKIE_OPTIONS = {
  httpOnly: true,
  secure: true,
  sameSite: "lax",
  path: "/",
} as const;

export const SESSION_COOKIE_NAMES = [
  COOKIE_NAMES.idToken,
  COOKIE_NAMES.accessToken,
  COOKIE_NAMES.refreshToken,
];

export function tokenCookieMaxAge(expiresIn: number): number {
  return Math.max(expiresIn - ID_TOKEN_RENEWAL_MARGIN_SECONDS, 1);
}

export function writeTokenCookies(
  store: CookieWriter,
  tokens: RenewedTokens,
): void {
  const maxAge = tokenCookieMaxAge(tokens.expiresIn);
  store.set(COOKIE_NAMES.idToken, tokens.idToken, {
    ...SESSION_COOKIE_OPTIONS,
    maxAge,
  });
  store.set(COOKIE_NAMES.accessToken, tokens.accessToken, {
    ...SESSION_COOKIE_OPTIONS,
    maxAge,
  });
}

export function writeRefreshTokenCookie(
  store: CookieWriter,
  refreshToken: string,
): void {
  store.set(COOKIE_NAMES.refreshToken, refreshToken, {
    ...SESSION_COOKIE_OPTIONS,
    maxAge: REFRESH_TOKEN_LIFETIME_SECONDS,
  });
}

export function deleteSessionCookies(store: CookieWriter): void {
  for (const name of SESSION_COOKIE_NAMES) store.delete(name);
}
