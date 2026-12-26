import type { PrivateApiGatewayEvent } from "../../../http/api-gateway";
import { ListClinicUsersUseCase } from "../application/list-clinic-users.usecase";
import { handleListClinicUsers } from "./organization-users.http";
import { buildOrganizationUsersPieces } from "./organization-users-dependencies";

const { authorizeRequest, members } = buildOrganizationUsersPieces();
const dependencies = {
  authorizeRequest,
  listClinicUsers: new ListClinicUsersUseCase(members),
};

export const handler = (event: PrivateApiGatewayEvent) =>
  handleListClinicUsers(event, dependencies);
