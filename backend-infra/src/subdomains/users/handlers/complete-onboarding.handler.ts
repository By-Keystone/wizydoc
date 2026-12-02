import { AuthorizeRequestUseCase } from "../../../authorization/application/authorize-request.usecase";
import { readRoutePolicy } from "../../../authorization/handlers/private-route";
import { DynamoDBClinicOrganizations } from "../../../authorization/infrastructure/persistence/dynamodb/clinic-organizations";
import { SessionRepository } from "../../../authorization/infrastructure/persistence/dynamodb/session.repository";
import { getClient } from "../../../dynamodb/client";
import { requireEnv } from "../../../env";
import type { PrivateApiGatewayEvent } from "../../../http/api-gateway";
import { CompleteOnboardingUseCase } from "../application/complete-onboarding.usecase";
import { OnboardingProgressReader } from "../application/onboarding-progress";
import { DynamoDBAccountOverviews } from "../infrastructure/persistence/dynamodb/account-overviews";
import { UserProfileRepository } from "../infrastructure/persistence/dynamodb/user-profile.repository";
import { handleCompleteOnboarding } from "./complete-onboarding.http";

const tableName = requireEnv("TABLE_NAME");
const documentClient = getClient();
const profiles = new UserProfileRepository(documentClient, tableName);

const dependencies = {
  authorizeRequest: new AuthorizeRequestUseCase(
    new SessionRepository(documentClient, tableName),
    new DynamoDBClinicOrganizations(documentClient, tableName),
    readRoutePolicy(),
  ),
  completeOnboarding: new CompleteOnboardingUseCase(
    new OnboardingProgressReader(
      new DynamoDBAccountOverviews(documentClient, tableName),
      profiles,
    ),
    profiles,
  ),
};

export const handler = (event: PrivateApiGatewayEvent) =>
  handleCompleteOnboarding(event, dependencies);
