import "server-only";

import { backendFetch } from "@/lib/api/backend/fetch";
import { cognitoTokensSchema } from "@/lib/api/backend/tokens";
import z from "zod";
import type { CognitoTokens, ConfirmSignUpInput } from "./types";

const post = (path: string, body: object) =>
  backendFetch(path, { method: "POST", body });

const verifyCodeResponseSchema = z.object({ verificationToken: z.string() });

export const signUpApi = {
  requestCode: (email: string) => post("/api/auth/sign-up/code", { email }),
  verifyCode: async (email: string, code: string): Promise<string> => {
    const response = await post("/api/auth/sign-up/code/verify", {
      email,
      code,
    });
    return verifyCodeResponseSchema.parse(await response.json())
      .verificationToken;
  },
  confirm: async (input: ConfirmSignUpInput): Promise<CognitoTokens | null> => {
    const response = await post("/api/auth/sign-up/confirm", input);
    const payload = await response.json().catch(() => null);
    const tokens = cognitoTokensSchema.safeParse(payload);
    return tokens.success ? tokens.data : null;
  },
};
