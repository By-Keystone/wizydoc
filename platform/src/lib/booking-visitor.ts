import "server-only";

import { COOKIE_NAMES } from "@/lib/auth/cookies";
import { cookies } from "next/headers";

// El visitante anónimo del portal de reservas, para que el backend cuente a
// cada persona una vez al día en el link cerrado
// (docs/features/portal-reservas-serverless/plan.md, D-5). Un valor al azar,
// sin nada que identifique al paciente.
const VISITOR_COOKIE = "booking_visitor_id";
const VISITOR_COOKIE_MAX_AGE_SECONDS = 30 * 24 * 60 * 60;
// La forma que acepta el backend; otra (una cookie alterada) se reemplaza.
const VISITOR_ID_PATTERN = /^[A-Za-z0-9_-]{16,64}$/;

/** El `visitorId` de este navegador. Lo crea si no existe y renueva su plazo. */
export async function bookingVisitorId(): Promise<string> {
  const store = await cookies();
  const current = store.get(VISITOR_COOKIE)?.value;
  const visitorId =
    current && VISITOR_ID_PATTERN.test(current) ? current : crypto.randomUUID();
  store.set(VISITOR_COOKIE, visitorId, {
    httpOnly: true,
    secure: true,
    sameSite: "lax",
    path: "/clinic",
    maxAge: VISITOR_COOKIE_MAX_AGE_SECONDS,
  });
  return visitorId;
}

/**
 * Si el navegador tiene sesión de WizyDoc. Un paciente no tiene cuenta: quien
 * la tiene es personal de algún consultorio, y su visita no se cuenta (D-6).
 * También con sólo el refresh token: el ID token vence en una hora, y el
 * middleware no lo renueva en el portal, que es público.
 */
export async function hasWizyDocSession(): Promise<boolean> {
  const store = await cookies();
  return Boolean(
    store.get(COOKIE_NAMES.idToken)?.value ||
      store.get(COOKIE_NAMES.refreshToken)?.value,
  );
}
