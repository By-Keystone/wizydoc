import { CognitoIdentityProviderClient } from "@aws-sdk/client-cognito-identity-provider";
import { SESv2Client } from "@aws-sdk/client-sesv2";
import { requireEnv } from "../../../env";
import type { PrivateApiGatewayEvent } from "../../../http/api-gateway";
import { InviteClinicUserUseCase } from "../application/invite-clinic-user.usecase";
import { SesInvitationEmails } from "../infrastructure/email/ses/invitation-emails";
import { CognitoInviteeIdentities } from "../infrastructure/identity-provider/cognito/invitee-identities";
import { DynamoDBInvitations } from "../infrastructure/persistence/dynamodb/invitations";
import { DynamoDBMemberAssignments } from "../infrastructure/persistence/dynamodb/member-assignments";
import { handleInviteClinicUser } from "./invite-clinic-user.http";
import { buildOrganizationUsersPieces } from "./organization-users-dependencies";

const tableName = requireEnv("TABLE_NAME");
const { authorizeRequest, client, directory, members, owners } =
  buildOrganizationUsersPieces();

const dependencies = {
  authorizeRequest,
  inviteClinicUser: new InviteClinicUserUseCase(
    directory,
    members,
    owners,
    new CognitoInviteeIdentities(
      new CognitoIdentityProviderClient({}),
      requireEnv("USER_POOL_ID"),
    ),
    new DynamoDBMemberAssignments(client, tableName),
    new DynamoDBInvitations(client, tableName),
    new SesInvitationEmails(new SESv2Client({}), {
      fromAddress: requireEnv("EMAIL_FROM"),
      frontendUrl: requireEnv("FRONTEND_URL"),
      templateName: requireEnv("INVITATION_TEMPLATE"),
    }),
  ),
};

export const handler = (event: PrivateApiGatewayEvent) =>
  handleInviteClinicUser(event, dependencies);
