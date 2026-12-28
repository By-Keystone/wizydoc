import type { PrivateApiGatewayEvent } from "../../../http/api-gateway";
import { InviteOrganizationUserUseCase } from "../application/invite-organization-user.usecase";
import { handleInviteOrganizationUser } from "./invite-organization-user.http";
import { buildInviteeSteps } from "./invitee-steps-dependencies";
import { buildOrganizationUsersPieces } from "./organization-users-dependencies";

const { authorizeRequest, client, directory, members, owners, appointments } =
  buildOrganizationUsersPieces();

const dependencies = {
  authorizeRequest,
  inviteOrganizationUser: new InviteOrganizationUserUseCase(
    directory,
    members,
    owners,
    appointments,
    buildInviteeSteps(client),
  ),
};

export const handler = (event: PrivateApiGatewayEvent) =>
  handleInviteOrganizationUser(event, dependencies);
