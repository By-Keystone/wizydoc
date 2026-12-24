import { SESv2Client } from "@aws-sdk/client-sesv2";
import { getClient } from "../../../dynamodb/client";
import { requireEnv } from "../../../env";
import type { ApiGatewayEvent } from "../../../http/api-gateway";
import { RequestPasswordResetUseCase } from "../application/request-password-reset.usecase";
import { SesPasswordResetEmails } from "../infrastructure/email/ses/password-reset-emails";
import {
  DynamoDBIpRateLimit,
  PASSWORD_RESET_SEND_RATE_LIMIT,
} from "../infrastructure/persistence/dynamodb/ip-rate-limit";
import { PasswordResetRepository } from "../infrastructure/persistence/dynamodb/password-reset.repository";
import { UserRepository } from "../infrastructure/persistence/dynamodb/user.repository";
import { handleRequestPasswordReset } from "./request-password-reset.http";

const tableName = requireEnv("TABLE_NAME");
const documentClient = getClient();

const dependencies = {
  sendAttempts: new DynamoDBIpRateLimit(
    documentClient,
    tableName,
    PASSWORD_RESET_SEND_RATE_LIMIT,
  ),
  requestPasswordReset: new RequestPasswordResetUseCase(
    new UserRepository(documentClient, tableName),
    new PasswordResetRepository(documentClient, tableName),
    new SesPasswordResetEmails(new SESv2Client({}), {
      fromAddress: requireEnv("EMAIL_FROM"),
      frontendUrl: requireEnv("FRONTEND_URL"),
      templateName: requireEnv("PASSWORD_RESET_TEMPLATE"),
    }),
  ),
};

export const handler = (event: ApiGatewayEvent) =>
  handleRequestPasswordReset(event, dependencies);
