import { SendEmailCommand, type SESv2Client } from "@aws-sdk/client-sesv2";
import type {
  DoctorCancellationNotice,
  DoctorRescheduleNotice,
  ISelfManagementEmails,
  PatientCancellationNotice,
  PatientRescheduleNotice,
} from "../../../application/ports/self-management-emails.port";

export interface SelfManagementTemplates {
  cancelledPatient: string;
  cancelledDoctor: string;
  rescheduledPatient: string;
  rescheduledDoctor: string;
}

export interface SesSelfManagementEmailsSettings {
  fromAddress: string;
  /** Sólo las de la Lambda: cada una tiene permiso sólo para las suyas. */
  templates: Partial<SelfManagementTemplates>;
  frontendUrl: string;
}

export class SesSelfManagementEmails implements ISelfManagementEmails {
  constructor(
    private readonly sesClient: SESv2Client,
    private readonly settings: SesSelfManagementEmailsSettings,
  ) {}

  async sendToPatient({
    to,
    accessToken,
  }: PatientCancellationNotice): Promise<void> {
    await this.send(to, this.template("cancelledPatient"), {
      // El mismo link sigue mostrando la cita, ya cancelada.
      manageUrl: this.manageUrlOf(accessToken),
    });
  }

  async sendRescheduleToPatient({
    to,
    accessToken,
    ...notice
  }: PatientRescheduleNotice): Promise<void> {
    await this.send(to, this.template("rescheduledPatient"), {
      ...notice,
      manageUrl: this.manageUrlOf(accessToken),
    });
  }

  async sendRescheduleToDoctor({
    to,
    doctorName,
    accountId,
    clinicId,
    ...notice
  }: DoctorRescheduleNotice): Promise<void> {
    await this.send(to, this.template("rescheduledDoctor"), {
      ...notice,
      doctorName: doctorName ?? "",
      agendaUrl: this.agendaUrlOf(accountId, clinicId),
    });
  }

  private template(name: keyof SelfManagementTemplates): string {
    const template = this.settings.templates[name];
    if (!template) throw new Error(`Falta la plantilla ${name}`);
    return template;
  }

  private manageUrlOf(accessToken: string): string {
    return new URL(
      `/appointment/manage/${encodeURIComponent(accessToken)}`,
      this.settings.frontendUrl,
    ).href;
  }

  private agendaUrlOf(accountId: string, clinicId: string): string {
    return new URL(
      `/account/${accountId}/clinic/${clinicId}/dashboard`,
      this.settings.frontendUrl,
    ).href;
  }

  async sendToDoctor({
    to,
    doctorName,
    accountId,
    clinicId,
    ...notice
  }: DoctorCancellationNotice): Promise<void> {
    await this.send(to, this.template("cancelledDoctor"), {
      ...notice,
      // Las plantillas de SES omiten un `{{#if}}` con valor vacío.
      doctorName: doctorName ?? "",
      agendaUrl: this.agendaUrlOf(accountId, clinicId),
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
