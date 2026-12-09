import { AuthorizeRequestUseCase } from "../../../authorization/application/authorize-request.usecase";
import { readRoutePolicy } from "../../../authorization/handlers/private-route";
import { DynamoDBClinicOrganizations } from "../../../authorization/infrastructure/persistence/dynamodb/clinic-organizations";
import { SessionRepository } from "../../../authorization/infrastructure/persistence/dynamodb/session.repository";
import { getClient } from "../../../dynamodb/client";
import { requireEnv } from "../../../env";
import type { PrivateApiGatewayEvent } from "../../../http/api-gateway";
import { GetOrganizationSummaryUseCase } from "../application/get-organization-summary.usecase";
import { DynamoDBClinicSchedules } from "../infrastructure/persistence/dynamodb/clinic-schedules";
import { OrganizationDirectory } from "../infrastructure/persistence/dynamodb/organization-directory";
import { handleGetOrganizationSummary } from "./get-organization-summary.http";

const tableName = requireEnv("TABLE_NAME");
const documentClient = getClient();

const dependencies = {
  authorizeRequest: new AuthorizeRequestUseCase(
    new SessionRepository(documentClient, tableName),
    new DynamoDBClinicOrganizations(documentClient, tableName),
    readRoutePolicy(),
  ),
  getOrganizationSummary: new GetOrganizationSummaryUseCase(
    new OrganizationDirectory(documentClient, tableName),
    new DynamoDBClinicSchedules(documentClient, tableName),
  ),
};

export const handler = (event: PrivateApiGatewayEvent) =>
  handleGetOrganizationSummary(event, dependencies);
