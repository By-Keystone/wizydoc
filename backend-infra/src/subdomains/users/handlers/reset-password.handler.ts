import { CognitoIdentityProviderClient } from "@aws-sdk/client-cognito-identity-provider";
import { getClient } from "../../../dynamodb/client";
import { requireEnv } from "../../../env";
import type { ApiGatewayEvent } from "../../../http/api-gateway";
import { ResetPasswordUseCase } from "../application/reset-password.usecase";
import { CognitoIdentityProvider } from "../infrastructure/identity-provider/cognito/cognito";
import {
  DynamoDBIpRateLimit,
  PASSWORD_RESET_RATE_LIMIT,
} from "../infrastructure/persistence/dynamodb/ip-rate-limit";
import { PasswordResetRepository } from "../infrastructure/persistence/dynamodb/password-reset.repository";
import { UserRepository } from "../infrastructure/persistence/dynamodb/user.repository";
import { handleResetPassword } from "./reset-password.http";

const tableName = requireEnv("TABLE_NAME");
const documentClient = getClient();

const dependencies = {
  attempts: new DynamoDBIpRateLimit(
    documentClient,
    tableName,
    PASSWORD_RESET_RATE_LIMIT,
  ),
  resetPassword: new ResetPasswordUseCase(
    new PasswordResetRepository(documentClient, tableName),
    new UserRepository(documentClient, tableName),
    new CognitoIdentityProvider(
      new CognitoIdentityProviderClient({}),
      requireEnv("USER_POOL_ID"),
    ),
  ),
};

export const handler = (event: ApiGatewayEvent) =>
  handleResetPassword(event, dependencies);
