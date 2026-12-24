import { AuthorizeRequestUseCase } from "../../../authorization/application/authorize-request.usecase";
import { readRoutePolicy } from "../../../authorization/handlers/private-route";
import { DynamoDBClinicOrganizations } from "../../../authorization/infrastructure/persistence/dynamodb/clinic-organizations";
import { SessionRepository } from "../../../authorization/infrastructure/persistence/dynamodb/session.repository";
import { getClient } from "../../../dynamodb/client";
import { requireEnv } from "../../../env";
import type { PrivateApiGatewayEvent } from "../../../http/api-gateway";
import { GetClinicMetricsUseCase } from "../application/get-clinic-metrics.usecase";
import { DynamoDBAccountPlans } from "../infrastructure/persistence/dynamodb/account-plans";
import { DynamoDBBookingDirectory } from "../infrastructure/persistence/dynamodb/booking-directory";
import { DynamoDBClinicDay } from "../infrastructure/persistence/dynamodb/clinic-day";
import { handleGetClinicMetrics } from "./get-clinic-metrics.http";

const tableName = requireEnv("TABLE_NAME");
const documentClient = getClient();

const dependencies = {
  authorizeRequest: new AuthorizeRequestUseCase(
    new SessionRepository(documentClient, tableName),
    new DynamoDBClinicOrganizations(documentClient, tableName),
    readRoutePolicy(),
  ),
  getClinicMetrics: new GetClinicMetricsUseCase(
    new DynamoDBAccountPlans(documentClient, tableName),
    new DynamoDBClinicDay(documentClient, tableName),
    new DynamoDBBookingDirectory(documentClient, tableName),
  ),
};

export const handler = (event: PrivateApiGatewayEvent) =>
  handleGetClinicMetrics(event, dependencies);
