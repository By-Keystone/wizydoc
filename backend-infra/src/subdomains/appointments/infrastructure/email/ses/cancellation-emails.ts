import { SendEmailCommand, type SESv2Client } from "@aws-sdk/client-sesv2";
import type {
  DoctorCancellationNotice,
  ICancellationEmails,
  PatientCancellationNotice,
} from "../../../application/ports/cancellation-emails.port";

export interface SesCancellationEmailsSettings {
  fromAddress: string;
  patientTemplate: string;
  doctorTemplate: string;
  frontendUrl: string;
}

export class SesCancellationEmails implements ICancellationEmails {
  constructor(
    private readonly sesClient: SESv2Client,
    private readonly settings: SesCancellationEmailsSettings,
  ) {}

  async sendToPatient({
    to,
    accessToken,
  }: PatientCancellationNotice): Promise<void> {
    await this.send(to, this.settings.patientTemplate, {
      // El mismo link sigue mostrando la cita, ya cancelada.
      manageUrl: new URL(
        `/appointment/manage/${encodeURIComponent(accessToken)}`,
        this.settings.frontendUrl,
      ).href,
    });
  }

  async sendToDoctor({
    to,
    doctorName,
    accountId,
    clinicId,
    ...notice
  }: DoctorCancellationNotice): Promise<void> {
    await this.send(to, this.settings.doctorTemplate, {
      ...notice,
      // Las plantillas de SES omiten un `{{#if}}` con valor vacío.
      doctorName: doctorName ?? "",
      agendaUrl: new URL(
        `/account/${accountId}/clinic/${clinicId}/dashboard`,
        this.settings.frontendUrl,
      ).href,
    });
  }

  private async send(
    to: string,
    templateName: string,
    placeholders: Record<string, unknown>,
  ): Promise<void> {
    await this.sesClient.send(
      new SendEmailCommand({
        FromEmailAddress: this.settings.fromAddress,
        Destination: { ToAddresses: [to] },
        Content: {
          Template: {
            TemplateName: templateName,
            TemplateData: JSON.stringify(placeholders),
          },
        },
      }),
    );
  }
}
