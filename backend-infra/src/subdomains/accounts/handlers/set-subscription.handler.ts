import { AuthorizeRequestUseCase } from "../../../authorization/application/authorize-request.usecase";
import { readRoutePolicy } from "../../../authorization/handlers/private-route";
import { DynamoDBClinicOrganizations } from "../../../authorization/infrastructure/persistence/dynamodb/clinic-organizations";
import { SessionRepository } from "../../../authorization/infrastructure/persistence/dynamodb/session.repository";
import { getClient } from "../../../dynamodb/client";
import { requireEnv } from "../../../env";
import type { PrivateApiGatewayEvent } from "../../../http/api-gateway";
import { SetSubscriptionUseCase } from "../application/set-subscription.usecase";
import { DynamoDBAccountOwners } from "../infrastructure/persistence/dynamodb/account-owners";
import { SubscriptionRepository } from "../infrastructure/persistence/dynamodb/subscription.repository";
import { handleSetSubscription } from "./set-subscription.http";

const tableName = requireEnv("TABLE_NAME");
const documentClient = getClient();

const dependencies = {
  authorizeRequest: new AuthorizeRequestUseCase(
    new SessionRepository(documentClient, tableName),
    new DynamoDBClinicOrganizations(documentClient, tableName),
    readRoutePolicy(),
  ),
  setSubscription: new SetSubscriptionUseCase(
    new DynamoDBAccountOwners(documentClient, tableName),
    new SubscriptionRepository(documentClient, tableName),
  ),
};

export const handler = (event: PrivateApiGatewayEvent) =>
  handleSetSubscription(event, dependencies);
