import { AuthorizeRequestUseCase } from "../../../authorization/application/authorize-request.usecase";
import { readRoutePolicy } from "../../../authorization/handlers/private-route";
import { DynamoDBClinicOrganizations } from "../../../authorization/infrastructure/persistence/dynamodb/clinic-organizations";
import { SessionRepository } from "../../../authorization/infrastructure/persistence/dynamodb/session.repository";
import { getClient } from "../../../dynamodb/client";
import { requireEnv } from "../../../env";
import type { PrivateApiGatewayEvent } from "../../../http/api-gateway";
import { IdempotencyRecords } from "../../../idempotency/idempotency-records";
import { CreateOrganizationUseCase } from "../application/create-organization.usecase";
import { DynamoDBAccountOwners } from "../infrastructure/persistence/dynamodb/account-owners";
import { OrganizationRepository } from "../infrastructure/persistence/dynamodb/organization.repository";
import { handleCreateOrganization } from "./create-organization.http";

const tableName = requireEnv("TABLE_NAME");
const documentClient = getClient();

const dependencies = {
  authorizeRequest: new AuthorizeRequestUseCase(
    new SessionRepository(documentClient, tableName),
    new DynamoDBClinicOrganizations(documentClient, tableName),
    readRoutePolicy(),
  ),
  createOrganization: new CreateOrganizationUseCase(
    new DynamoDBAccountOwners(documentClient, tableName),
    new OrganizationRepository(documentClient, tableName),
    new IdempotencyRecords(documentClient, tableName),
  ),
};

export const handler = (event: PrivateApiGatewayEvent) =>
  handleCreateOrganization(event, dependencies);
