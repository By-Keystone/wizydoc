import type { PrivateApiGatewayEvent } from "../../../http/api-gateway";
import { LookupOrganizationUserUseCase } from "../application/lookup-organization-user.usecase";
import { handleLookupOrganizationUser } from "./organization-users.http";
import { buildOrganizationUsersPieces } from "./organization-users-dependencies";

const { authorizeRequest, directory, members, owners, appointments } =
  buildOrganizationUsersPieces();
const dependencies = {
  authorizeRequest,
  lookupOrganizationUser: new LookupOrganizationUserUseCase(
    directory,
    members,
    owners,
    appointments,
  ),
};

export const handler = (event: PrivateApiGatewayEvent) =>
  handleLookupOrganizationUser(event, dependencies);
