import { AuthorizeRequestUseCase } from "../../../authorization/application/authorize-request.usecase";
import { readRoutePolicy } from "../../../authorization/handlers/private-route";
import { DynamoDBClinicOrganizations } from "../../../authorization/infrastructure/persistence/dynamodb/clinic-organizations";
import { SessionRepository } from "../../../authorization/infrastructure/persistence/dynamodb/session.repository";
import { getClient } from "../../../dynamodb/client";
import { requireEnv } from "../../../env";
import type { PrivateApiGatewayEvent } from "../../../http/api-gateway";
import { ListOrganizationsUseCase } from "../application/list-organizations.usecase";
import { OrganizationDirectory } from "../infrastructure/persistence/dynamodb/organization-directory";
import { handleListOrganizations } from "./list-organizations.http";

const tableName = requireEnv("TABLE_NAME");
const documentClient = getClient();

const dependencies = {
  authorizeRequest: new AuthorizeRequestUseCase(
    new SessionRepository(documentClient, tableName),
    new DynamoDBClinicOrganizations(documentClient, tableName),
    readRoutePolicy(),
  ),
  listOrganizations: new ListOrganizationsUseCase(
    new OrganizationDirectory(documentClient, tableName),
  ),
};

export const handler = (event: PrivateApiGatewayEvent) =>
  handleListOrganizations(event, dependencies);
