import type { PrivateApiGatewayEvent } from "../../../http/api-gateway";
import { InviteClinicUserUseCase } from "../application/invite-clinic-user.usecase";
import { handleInviteClinicUser } from "./invite-clinic-user.http";
import { buildInviteeSteps } from "./invitee-steps-dependencies";
import { buildOrganizationUsersPieces } from "./organization-users-dependencies";

const { authorizeRequest, client, directory, members, owners } =
  buildOrganizationUsersPieces();

const dependencies = {
  authorizeRequest,
  inviteClinicUser: new InviteClinicUserUseCase(
    directory,
    members,
    owners,
    buildInviteeSteps(client),
  ),
};

export const handler = (event: PrivateApiGatewayEvent) =>
  handleInviteClinicUser(event, dependencies);
