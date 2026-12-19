import { CognitoIdentityProviderClient } from "@aws-sdk/client-cognito-identity-provider";
import { AuthorizeRequestUseCase } from "../../../authorization/application/authorize-request.usecase";
import { readRoutePolicy } from "../../../authorization/handlers/private-route";
import { DynamoDBClinicOrganizations } from "../../../authorization/infrastructure/persistence/dynamodb/clinic-organizations";
import { SessionRepository } from "../../../authorization/infrastructure/persistence/dynamodb/session.repository";
import { getClient } from "../../../dynamodb/client";
import { requireEnv } from "../../../env";
import type { PrivateApiGatewayEvent } from "../../../http/api-gateway";
import { ChangePasswordUseCase } from "../application/change-password.usecase";
import { CognitoIdentityProvider } from "../infrastructure/identity-provider/cognito/cognito";
import { CognitoSessionProvider } from "../infrastructure/identity-provider/cognito/cognito-session";
import { handleChangePassword } from "./change-password.http";

const tableName = requireEnv("TABLE_NAME");
const userPoolId = requireEnv("USER_POOL_ID");
const documentClient = getClient();
const cognitoClient = new CognitoIdentityProviderClient({});

const dependencies = {
  authorizeRequest: new AuthorizeRequestUseCase(
    new SessionRepository(documentClient, tableName),
    new DynamoDBClinicOrganizations(documentClient, tableName),
    readRoutePolicy(),
  ),
  changePassword: new ChangePasswordUseCase(
    new CognitoSessionProvider(cognitoClient, {
      userPoolId,
      clientId: requireEnv("PLATFORM_CLIENT_ID"),
    }),
    new CognitoIdentityProvider(cognitoClient, userPoolId),
  ),
};

export const handler = (event: PrivateApiGatewayEvent) =>
  handleChangePassword(event, dependencies);
