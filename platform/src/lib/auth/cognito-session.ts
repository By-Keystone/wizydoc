import "server-only";

import type { CognitoTokens } from "@/lib/api/backend/tokens";
import { cookies } from "next/headers";
import { writeRefreshTokenCookie, writeTokenCookies } from "./session-cookies";

export async function saveCognitoSession(tokens: CognitoTokens): Promise<void> {
  const cookieStore = await cookies();
  writeTokenCookies(cookieStore, tokens);
  writeRefreshTokenCookie(cookieStore, tokens.refreshToken);
}
