import { type NextRequest, NextResponse } from "next/server";
import { getSessionCookie } from "better-auth/cookies";
import { isServerlessBackend } from "@/lib/backend";
import { COOKIE_NAMES } from "@/lib/auth/cookies";
import {
  deleteSessionCookies,
  writeTokenCookies,
} from "@/lib/auth/session-cookies";
import { renewSession } from "@/lib/auth/session-renewal";

const PUBLIC_PATHS = [
  "/register",
  "/login",
  "/confirm-email",
  "/forgot-password",
  "/reset-password",
  "/invite/accept",
];

// Rutas públicas con segmentos dinámicos, que no calzan con match exacto.
const PUBLIC_PATH_PATTERNS = [
  /^\/clinic\/[^/]+\/create-appointment$/,
  /^\/appointment\/manage\/[^/]+$/,
  // Rewrite de /invite/accept hacia el api (ver next.config.ts): el propio
  // flujo de invitación llama estos endpoints antes de que exista sesión.
  /^\/api\/invitations(\/|$)/,
];

function isPublicPath(pathname: string) {
  return (
    PUBLIC_PATHS.includes(pathname) ||
    PUBLIC_PATH_PATTERNS.some((pattern) => pattern.test(pathname))
  );
}

function redirectToLogin(request: NextRequest) {
  const loginUrl = new URL("/login", request.url);
  loginUrl.searchParams.set("callbackUrl", request.nextUrl.pathname);
  return NextResponse.redirect(loginUrl);
}

/**
 * Con `BACKEND=serverless`, la sesión son las cookies de Cognito. La cookie
 * del ID token vence un minuto antes que el token; si falta y queda el refresh
 * token, se renueva aquí porque los Server Components no pueden escribir
 * cookies (D-2 de docs/features/sesion-cognito/plan.md). El token no se valida:
 * lo valida el autorizador del gateway en cada pedido.
 *
 * Devuelve la respuesta con los tokens nuevos, o `"expired"` / `"failed"` /
 * `"none"` para que quien llama decida qué hacer sin sesión.
 */
async function renewCognitoSession(request: NextRequest) {
  if (request.cookies.has(COOKIE_NAMES.idToken)) return NextResponse.next();

  const refreshToken = request.cookies.get(COOKIE_NAMES.refreshToken)?.value;
  if (!refreshToken) return "none";

  const renewal = await renewSession(refreshToken, request.headers);
  if (renewal.status !== "renewed") return renewal.status;

  // Los tokens nuevos van también en el pedido en curso, para que las páginas
  // de esta misma navegación ya los lean.
  request.cookies.set(COOKIE_NAMES.idToken, renewal.tokens.idToken);
  request.cookies.set(COOKIE_NAMES.accessToken, renewal.tokens.accessToken);
  const response = NextResponse.next({
    request: { headers: request.headers },
  });
  writeTokenCookies(response.cookies, renewal.tokens);
  return response;
}

async function requireCognitoSession(request: NextRequest) {
  const result = await renewCognitoSession(request);
  if (typeof result !== "string") return result;

  const response = redirectToLogin(request);
  if (result === "expired") deleteSessionCookies(response.cookies);
  return response;
}

// `/login` es pública, pero con un refresh token vigente la sesión sigue: se
// renueva para que la página la vea y no muestre el formulario a quien ya
// inició sesión.
async function renewOnLogin(request: NextRequest) {
  const result = await renewCognitoSession(request);
  if (typeof result !== "string") return result;

  const response = NextResponse.next();
  if (result === "expired") deleteSessionCookies(response.cookies);
  return response;
}

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  if (isServerlessBackend() && pathname === "/login") {
    return renewOnLogin(request);
  }

  if (isPublicPath(pathname)) {
    return NextResponse.next();
  }

  if (isServerlessBackend()) return requireCognitoSession(request);

  // Chequeo optimista: solo verifica la presencia de la cookie de sesión de
  // Better Auth (sin llamar a la BD). La validación real —sesión válida,
  // onboarding, recurso activo— ocurre en los layouts/páginas.
  const sessionCookie = getSessionCookie(request);

  if (!sessionCookie) {
    return redirectToLogin(request);
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!api/auth|_next/static|_next/image|favicon.ico|.*\\..*).*)"],
};
