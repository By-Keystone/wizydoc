export interface ConfirmSignUpInput {
  email: string;
  password: string;
  verificationToken: string;
}

export type { CognitoTokens } from "@/lib/api/backend/tokens";
