import z from "zod";

export const cognitoTokensSchema = z.object({
  idToken: z.string(),
  accessToken: z.string(),
  refreshToken: z.string(),
  expiresIn: z.number().positive(),
});

export type CognitoTokens = z.infer<typeof cognitoTokensSchema>;

// Renovar no trae refresh token: el mismo sigue sirviendo hasta que vence
// (`backend-infra/docs/spec/sign-in/spec.md`).
export const renewedTokensSchema = cognitoTokensSchema.omit({
  refreshToken: true,
});

export type RenewedTokens = z.infer<typeof renewedTokensSchema>;
