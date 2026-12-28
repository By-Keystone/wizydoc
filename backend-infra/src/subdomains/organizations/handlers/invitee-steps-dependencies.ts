import { CognitoIdentityProviderClient } from "@aws-sdk/client-cognito-identity-provider";
import { SESv2Client } from "@aws-sdk/client-sesv2";
import type { DynamoDBDocumentClient } from "@aws-sdk/lib-dynamodb";
import { requireEnv } from "../../../env";
import { InviteeSteps } from "../application/invitee-steps";
import { SesInvitationEmails } from "../infrastructure/email/ses/invitation-emails";
import { CognitoInviteeIdentities } from "../infrastructure/identity-provider/cognito/invitee-identities";
import { DynamoDBInvitations } from "../infrastructure/persistence/dynamodb/invitations";
import { DynamoDBMemberAssignments } from "../infrastructure/persistence/dynamodb/member-assignments";

/** Los pasos de invitar con Cognito, DynamoDB y SES: los mismos en las dos rutas. */
export const buildInviteeSteps = (client: DynamoDBDocumentClient) => {
  const tableName = requireEnv("TABLE_NAME");
  return new InviteeSteps(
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
  );
};
