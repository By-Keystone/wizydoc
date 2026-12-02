import { z } from "zod";
import { INVALID_REQUEST } from "../../../../http/messages";

export const refreshTokenSchema = z
  .string({ error: INVALID_REQUEST })
  .min(1, { error: INVALID_REQUEST })
  .brand<"RefreshTokenVO">();
