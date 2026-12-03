import { AuthorizeRequestUseCase } from "../../../authorization/application/authorize-request.usecase";
import { readRoutePolicy } from "../../../authorization/handlers/private-route";
import { DynamoDBClinicOrganizations } from "../../../authorization/infrastructure/persistence/dynamodb/clinic-organizations";
import { SessionRepository } from "../../../authorization/infrastructure/persistence/dynamodb/session.repository";
import { getClient } from "../../../dynamodb/client";
import { requireEnv } from "../../../env";
import type { PrivateApiGatewayEvent } from "../../../http/api-gateway";
import { CreateAccountOrganizationUseCase } from "../application/create-account-organization.usecase";
import { DynamoDBAccountOwners } from "../infrastructure/persistence/dynamodb/account-owners";
import { OrganizationDirectory } from "../infrastructure/persistence/dynamodb/organization-directory";
import { OrganizationRepository } from "../infrastructure/persistence/dynamodb/organization.repository";
import { handleCreateAccountOrganization } from "./create-account-organization.http";

const tableName = requireEnv("TABLE_NAME");
const documentClient = getClient();

const dependencies = {
  authorizeRequest: new AuthorizeRequestUseCase(
    new SessionRepository(documentClient, tableName),
    new DynamoDBClinicOrganizations(documentClient, tableName),
    readRoutePolicy(),
  ),
  createAccountOrganization: new CreateAccountOrganizationUseCase(
    new DynamoDBAccountOwners(documentClient, tableName),
    new OrganizationDirectory(documentClient, tableName),
    new OrganizationRepository(documentClient, tableName),
  ),
};

export const handler = (event: PrivateApiGatewayEvent) =>
  handleCreateAccountOrganization(event, dependencies);
