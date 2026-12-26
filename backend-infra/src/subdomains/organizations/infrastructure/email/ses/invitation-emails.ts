import { SendEmailCommand, type SESv2Client } from "@aws-sdk/client-sesv2";
import type {
  IInvitationEmails,
  InvitationEmail,
} from "../../../application/ports/invitation-emails.port";

export interface SesInvitationEmailsSettings {
  fromAddress: string;
  frontendUrl: string;
  templateName: string;
}

// La página del link de platform (docs/spec/user-invitations).
const ACCEPT_PATH = "/invite/accept";

export class SesInvitationEmails implements IInvitationEmails {
  constructor(
    private readonly sesClient: SESv2Client,
    private readonly settings: SesInvitationEmailsSettings,
  ) {}

  async sendInvitation({
    email,
    fullName,
    resourceName,
    token,
  }: InvitationEmail): Promise<void> {
    const inviteUrl = new URL(ACCEPT_PATH, this.settings.frontendUrl);
    inviteUrl.searchParams.set("token", token);
    await this.sesClient.send(
      new SendEmailCommand({
        FromEmailAddress: this.settings.fromAddress,
        Destination: { ToAddresses: [email] },
        Content: {
          Template: {
            TemplateName: this.settings.templateName,
            TemplateData: JSON.stringify({
              name: fullName,
              resourceName,
              inviteUrl: inviteUrl.href,
            }),
          },
        },
      }),
    );
  }
}
