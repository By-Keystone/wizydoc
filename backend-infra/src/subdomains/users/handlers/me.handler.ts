import { AuthorizeRequestUseCase } from "../../../authorization/application/authorize-request.usecase";
import { readRoutePolicy } from "../../../authorization/handlers/private-route";
import { DynamoDBClinicOrganizations } from "../../../authorization/infrastructure/persistence/dynamodb/clinic-organizations";
import { SessionRepository } from "../../../authorization/infrastructure/persistence/dynamodb/session.repository";
import { getClient } from "../../../dynamodb/client";
import { requireEnv } from "../../../env";
import type { PrivateApiGatewayEvent } from "../../../http/api-gateway";
import { GetMeUseCase } from "../application/get-me.usecase";
import { OnboardingProgressReader } from "../application/onboarding-progress";
import { DynamoDBAccountOverviews } from "../infrastructure/persistence/dynamodb/account-overviews";
import { UserProfileRepository } from "../infrastructure/persistence/dynamodb/user-profile.repository";
import { handleMe } from "./me.http";

const tableName = requireEnv("TABLE_NAME");
const documentClient = getClient();

const dependencies = {
  authorizeRequest: new AuthorizeRequestUseCase(
    new SessionRepository(documentClient, tableName),
    new DynamoDBClinicOrganizations(documentClient, tableName),
    readRoutePolicy(),
  ),
  getMe: new GetMeUseCase(
    new OnboardingProgressReader(
      new DynamoDBAccountOverviews(documentClient, tableName),
      new UserProfileRepository(documentClient, tableName),
    ),
  ),
};

export const handler = (event: PrivateApiGatewayEvent) =>
  handleMe(event, dependencies);
