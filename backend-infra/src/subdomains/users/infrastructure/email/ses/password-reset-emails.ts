import { SendEmailCommand, type SESv2Client } from "@aws-sdk/client-sesv2";
import type {
  IPasswordResetEmails,
  PasswordResetEmail,
} from "../../../application/ports/password-reset-emails.port";

export interface SesPasswordResetEmailsSettings {
  fromAddress: string;
  frontendUrl: string;
  templateName: string;
}

const RESET_PATH = "/reset-password";
// La plantilla dice «1 hora»: si cambia `PASSWORD_RESET_LIFETIME_MINUTES`,
// cambia también `password-reset.html` y `.txt`.

export class SesPasswordResetEmails implements IPasswordResetEmails {
  constructor(
    private readonly sesClient: SESv2Client,
    private readonly settings: SesPasswordResetEmailsSettings,
  ) {}

  async sendPasswordReset({
    email,
    givenName,
    token,
  }: PasswordResetEmail): Promise<void> {
    // En el fragmento: el navegador no lo manda al servidor ni en el
    // `Referer`, como el enlace de hoy.
    const resetUrl = new URL(RESET_PATH, this.settings.frontendUrl);
    resetUrl.hash = new URLSearchParams({ token }).toString();
    await this.sesClient.send(
      new SendEmailCommand({
        FromEmailAddress: this.settings.fromAddress,
        Destination: { ToAddresses: [email] },
        Content: {
          Template: {
            TemplateName: this.settings.templateName,
            TemplateData: JSON.stringify({
              greeting: givenName ? `Hola ${givenName},` : "Hola,",
              resetUrl: resetUrl.href,
            }),
          },
        },
      }),
    );
  }
}
