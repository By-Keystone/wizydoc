import { SendEmailCommand, type SESv2Client } from "@aws-sdk/client-sesv2";
import type {
  AppointmentConfirmation,
  IAppointmentEmails,
} from "../../../application/ports/appointment-emails.port";

export interface SesAppointmentEmailsSettings {
  fromAddress: string;
  confirmationTemplate: string;
}

export class SesAppointmentEmails implements IAppointmentEmails {
  constructor(
    private readonly sesClient: SESv2Client,
    private readonly settings: SesAppointmentEmailsSettings,
  ) {}

  async sendConfirmation({
    to,
    ...placeholders
  }: AppointmentConfirmation): Promise<void> {
    await this.sesClient.send(
      new SendEmailCommand({
        FromEmailAddress: this.settings.fromAddress,
        Destination: { ToAddresses: [to] },
        Content: {
          Template: {
            TemplateName: this.settings.confirmationTemplate,
            TemplateData: JSON.stringify(placeholders),
          },
        },
      }),
    );
  }
}
