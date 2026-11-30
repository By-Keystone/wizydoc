import type { ULID } from "ulid";

// Lo que la policy sabe del usuario de la sesión, leído de su ítem `USER#`.
// Del onboarding sólo le importa si lo terminó: el paso en que va se calcula
// en `GET /api/me` (docs/spec/onboarding-by-subdomain/spec.md).
export interface SessionUser {
  id: ULID;
  email: string;
  confirmed: boolean;
  accountId: ULID;
  onboardingCompleted: boolean;
  cognitoSub?: string;
}
