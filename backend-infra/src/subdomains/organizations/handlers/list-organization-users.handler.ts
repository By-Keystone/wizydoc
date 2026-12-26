import type { PrivateApiGatewayEvent } from "../../../http/api-gateway";
import { ListOrganizationUsersUseCase } from "../application/list-organization-users.usecase";
import { handleListOrganizationUsers } from "./organization-users.http";
import { buildOrganizationUsersPieces } from "./organization-users-dependencies";

const { authorizeRequest, directory, members } = buildOrganizationUsersPieces();
const dependencies = {
  authorizeRequest,
  listOrganizationUsers: new ListOrganizationUsersUseCase(directory, members),
};

export const handler = (event: PrivateApiGatewayEvent) =>
  handleListOrganizationUsers(event, dependencies);
