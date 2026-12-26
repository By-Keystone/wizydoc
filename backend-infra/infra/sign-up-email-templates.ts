import { readFileSync } from "node:fs";
import * as path from "node:path";
import { Stack } from "aws-cdk-lib";
import * as ses from "aws-cdk-lib/aws-ses";
import { Construct } from "constructs";

const TEMPLATES_DIRECTORY = path.join(__dirname, "email-templates");

const readTemplateFile = (fileName: string): string =>
  readFileSync(path.join(TEMPLATES_DIRECTORY, fileName), "utf8");

export interface SignUpEmailTemplate {
  name: string;
  arn: string;
}

export class SignUpEmailTemplates extends Construct {
  readonly accountExists: SignUpEmailTemplate;
  readonly signUpCode: SignUpEmailTemplate;
  // El correo de la cita reservada (docs/spec/booking-reserve). Vive aquí
  // para no repetir cómo se arma una plantilla de SES.
  readonly appointmentConfirmed: SignUpEmailTemplate;
  // Los avisos al dueño al 80 % y al 100 % del tope (docs/spec/booking-cap-emails).
  readonly monthlyCapWarning: SignUpEmailTemplate;
  readonly monthlyCapReached: SignUpEmailTemplate;
  // El enlace para crear una contraseña nueva (docs/spec/password-reset).
  readonly passwordReset: SignUpEmailTemplate;
  // Los avisos de una cita cancelada o reprogramada desde el link
  // (docs/spec/appointment-self-management).
  readonly appointmentCancelledPatient: SignUpEmailTemplate;
  readonly appointmentCancelledDoctor: SignUpEmailTemplate;
  readonly appointmentRescheduledPatient: SignUpEmailTemplate;
  readonly appointmentRescheduledDoctor: SignUpEmailTemplate;
  // La invitación a una sede u organización (docs/spec/user-invitations).
  readonly userInvitation: SignUpEmailTemplate;

  constructor(scope: Construct, id: string) {
    super(scope, id);

    this.accountExists = this.template(
      "account-exists",
      "Intentaron crear una cuenta con tu correo",
    );
    this.signUpCode = this.template(
      "sign-up-code",
      "Tu código para crear tu cuenta en WizyDoc",
    );
    this.appointmentConfirmed = this.template(
      "appointment-confirmed",
      "Tu cita en {{clinicName}} está reservada",
    );
    this.monthlyCapWarning = this.template(
      "monthly-cap-warning",
      "Llevas {{bookedCount}} de las {{monthlyCap}} citas de tu plan este mes",
    );
    this.monthlyCapReached = this.template(
      "monthly-cap-reached",
      "Tu link de reservas ya no recibe citas este mes",
    );
    this.passwordReset = this.template(
      "password-reset",
      "Crea tu contraseña nueva de WizyDoc",
    );
    this.appointmentCancelledPatient = this.template(
      "appointment-cancelled-patient",
      "Tu cita ha sido cancelada",
    );
    this.appointmentCancelledDoctor = this.template(
      "appointment-cancelled-doctor",
      "Tu paciente ha cancelado su cita en {{clinicName}}",
    );
    this.appointmentRescheduledPatient = this.template(
      "appointment-rescheduled-patient",
      "Tu cita se ha reprogramado para el {{dayMonth}} a las {{time}}",
    );
    this.appointmentRescheduledDoctor = this.template(
      "appointment-rescheduled-doctor",
      "Tu paciente ha reprogramado la cita en {{clinicName}}",
    );
    // El mismo asunto que Railway.
    this.userInvitation = this.template(
      "user-invitation",
      "WizyDoc - Invitación",
    );
  }

  private template(fileName: string, subject: string): SignUpEmailTemplate {
    const stack = Stack.of(this);
    const name = `${stack.stackName}-${fileName}`;

    new ses.CfnTemplate(this, fileName, {
      template: {
        templateName: name,
        subjectPart: subject,
        htmlPart: readTemplateFile(`${fileName}.html`),
        textPart: readTemplateFile(`${fileName}.txt`),
      },
    });

    return {
      name,
      arn: stack.formatArn({
        service: "ses",
        resource: "template",
        resourceName: name,
      }),
    };
  }
}
