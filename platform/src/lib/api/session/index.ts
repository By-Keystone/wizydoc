import "server-only";

import { backendFetch } from "@/lib/api/backend/fetch";
import {
  type CognitoTokens,
  cognitoTokensSchema,
} from "@/lib/api/backend/tokens";

export const sessionApi = {
  signIn: async (email: string, password: string): Promise<CognitoTokens> => {
    const response = await backendFetch("/api/auth/sign-in", {
      method: "POST",
      body: { email, password },
    });
    return cognitoTokensSchema.parse(await response.json());
  },
  // Responde 204 también si el refresh token ya no servía.
  signOut: (refreshToken: string) =>
    backendFetch("/api/auth/sign-out", {
      method: "POST",
      body: { refreshToken },
    }),
};
