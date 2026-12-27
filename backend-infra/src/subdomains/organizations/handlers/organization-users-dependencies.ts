import { AuthorizeRequestUseCase } from "../../../authorization/application/authorize-request.usecase";
import { readRoutePolicy } from "../../../authorization/handlers/private-route";
import { DynamoDBClinicOrganizations } from "../../../authorization/infrastructure/persistence/dynamodb/clinic-organizations";
import { SessionRepository } from "../../../authorization/infrastructure/persistence/dynamodb/session.repository";
import { getClient } from "../../../dynamodb/client";
import { requireEnv } from "../../../env";
import { DynamoDBAccountOwners } from "../infrastructure/persistence/dynamodb/account-owners";
import { OrganizationDirectory } from "../infrastructure/persistence/dynamodb/organization-directory";
import { DynamoDBOrganizationMembers } from "../infrastructure/persistence/dynamodb/organization-members";
import { DynamoDBPendingAppointments } from "../infrastructure/persistence/dynamodb/pending-appointments";

/** Las piezas que comparten las rutas de usuarios: una sola forma de armarlas. */
export const buildOrganizationUsersPieces = () => {
  const tableName = requireEnv("TABLE_NAME");
  const client = getClient();
  return {
    client,
    authorizeRequest: new AuthorizeRequestUseCase(
      new SessionRepository(client, tableName),
      new DynamoDBClinicOrganizations(client, tableName),
      readRoutePolicy(),
    ),
    directory: new OrganizationDirectory(client, tableName),
    members: new DynamoDBOrganizationMembers(client, tableName),
    owners: new DynamoDBAccountOwners(client, tableName),
    appointments: new DynamoDBPendingAppointments(client, tableName),
  };
};
