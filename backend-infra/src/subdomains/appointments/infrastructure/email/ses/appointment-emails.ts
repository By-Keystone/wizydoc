import { SendEmailCommand, type SESv2Client } from "@aws-sdk/client-sesv2";
import type { OwnerContact } from "../../../application/ports/owner-contacts.port";
import type {
  AppointmentConfirmation,
  IAppointmentEmails,
  MonthlyCapNotice,
} from "../../../application/ports/appointment-emails.port";

// «Pedir el plan» abre el WhatsApp de WizyDoc, como en el api de Railway:
// los planes de pago se asignan a mano durante la beta.
const WIZYDOC_WHATSAPP_NUMBER = "51993953674";

export interface SesAppointmentEmailsSettings {
  fromAddress: string;
  confirmationTemplate: string;
  monthlyCapWarningTemplate: string;
  monthlyCapReachedTemplate: string;
  frontendUrl: string;
}

const ownerIntroduction = ({ givenName, familyName, email }: OwnerContact) => {
  const name = [givenName, familyName].filter(Boolean).join(" ");
  return name ? `${name} (${email})` : email;
};

export class SesAppointmentEmails implements IAppointmentEmails {
  constructor(
    private readonly sesClient: SESv2Client,
    private readonly settings: SesAppointmentEmailsSettings,
  ) {}

  async sendConfirmation({
    to,
    accessToken,
    ...placeholders
  }: AppointmentConfirmation): Promise<void> {
    await this.send(to, this.settings.confirmationTemplate, {
      ...placeholders,
      // Las plantillas de SES omiten un `{{#if}}` con valor vacío: en Gratis
      // el correo sale sin el botón.
      manageUrl: accessToken ? this.manageUrlOf(accessToken) : "",
    });
  }

  /** La página de la cita en platform; el token va en la ruta, como hoy. */
  manageUrlOf(accessToken: string): string {
    return new URL(
      `/appointment/manage/${encodeURIComponent(accessToken)}`,
      this.settings.frontendUrl,
    ).href;
  }

  async sendMonthlyCapNotice({
    kind,
    owner,
    accountId,
    clinicId,
    clinicName,
    nextPlanMonthlyCap,
    ...notice
  }: MonthlyCapNotice): Promise<void> {
    const message = `Hola, soy ${ownerIntroduction(owner)}, de ${clinicName}. Quiero activar el plan ${notice.nextPlanName} en WizyDoc.`;
    // `encodeURIComponent` y no `URLSearchParams`: deja los espacios como
    // `%20`, como el api de Railway y platform; no todos leen `+`.
    const requestPlanUrl = `https://wa.me/${WIZYDOC_WHATSAPP_NUMBER}?text=${encodeURIComponent(message)}`;
    const panelUrl = new URL(
      `/account/${accountId}/clinic/${clinicId}/dashboard`,
      this.settings.frontendUrl,
    );

    await this.send(
      owner.email,
      kind === "warning"
        ? this.settings.monthlyCapWarningTemplate
        : this.settings.monthlyCapReachedTemplate,
      {
        ...notice,
        // Las plantillas de SES omiten un `{{#if}}` con valor vacío.
        ownerName: owner.givenName ?? "",
        nextPlanMonthlyCap: nextPlanMonthlyCap ?? "",
        requestPlanUrl,
        panelUrl: panelUrl.href,
      },
    );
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
