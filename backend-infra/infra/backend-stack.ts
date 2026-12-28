import * as path from "node:path";
import { Duration, Stack, type StackProps } from "aws-cdk-lib";
import * as apigateway from "aws-cdk-lib/aws-apigateway";
import type { ITableV2 } from "aws-cdk-lib/aws-dynamodb";
import * as iam from "aws-cdk-lib/aws-iam";
import * as lambda from "aws-cdk-lib/aws-lambda";
import { NodejsFunction } from "aws-cdk-lib/aws-lambda-nodejs";
import * as logs from "aws-cdk-lib/aws-logs";
import * as route53 from "aws-cdk-lib/aws-route53";
import type { Construct } from "constructs";
import { ApiGateway } from "./api-gateway";
import { Authentication } from "./authentication";
import { DynamoTables } from "./dynamo";
import type { RoutePolicy } from "../src/authorization/application/authorize-request.usecase";
import { senderAddressOf } from "./sender-address";
import { RateLimits } from "./rate-limits";
import {
  type SignUpEmailTemplate,
  SignUpEmailTemplates,
} from "./sign-up-email-templates";

const HEALTH_RESPONSE_HANDLER = `
exports.handler = async () => ({
  statusCode: 200,
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ status: "ok" }),
});
`;

const SUBDOMAINS_DIRECTORY = path.join(__dirname, "../src/subdomains");
const FUNCTION_TIMEOUT = Duration.seconds(15);
const FUNCTION_MEMORY_MB = 512;
const USER_EMAIL_INDEX = "GSI1";
const USER_COGNITO_SUB_INDEX = "GSI2";
// También agrupa las sedes de cada organización (`ORG#<id>`) y los miembros y
// los horarios de cada sede (`CLINIC#<id>`).
const ORGANIZATION_INDEX = "GSI1";
// Las citas de cada paciente (`PATIENT#<id>`).
const PATIENT_INDEX = "GSI2";

type TableAccess = Partial<
  Record<
    | "dynamodb:ConditionCheckItem"
    | "dynamodb:GetItem"
    | "dynamodb:Query"
    | "dynamodb:PutItem"
    | "dynamodb:UpdateItem"
    | "dynamodb:DeleteItem",
    string[]
  >
>;

// El portal de reservas sólo lee: la sede, el horario y el nombre del médico
// por su clave, y del índice sólo las particiones de las sedes.
const BOOKING_PORTAL_READ_ACCESS: TableAccess = {
  "dynamodb:GetItem": ["CLINIC#*", "USER#*"],
};
// Ver la cita del link de autogestión (docs/spec/appointment-self-management):
// la cita, el plan de su cuenta, la sede y el médico.
const GET_MANAGED_APPOINTMENT_ACCESS: TableAccess = {
  "dynamodb:GetItem": ["APPOINTMENT#*", "ACCOUNT#*", "CLINIC#*", "USER#*"],
};
// Los horarios para reprogramar desde el link: la cita y su plan, más lo que
// lee el portal para los horarios del médico.
const RESCHEDULE_SLOTS_ACCESS: TableAccess = {
  "dynamodb:GetItem": ["APPOINTMENT#*", "ACCOUNT#*", "CLINIC#*", "USER#*"],
};
// Reprogramar desde el link: lo que leen los horarios y la transacción que
// mueve la cita, libera su horario y toma el nuevo.
const RESCHEDULE_MANAGED_APPOINTMENT_ACCESS: TableAccess = {
  "dynamodb:GetItem": ["APPOINTMENT#*", "ACCOUNT#*", "CLINIC#*", "USER#*"],
  "dynamodb:UpdateItem": ["APPOINTMENT#*"],
  "dynamodb:DeleteItem": ["SLOT#*"],
  "dynamodb:PutItem": ["SLOT#*"],
};
// Cancelar desde el link: lo que lee «ver», con el médico para su aviso, y la
// transacción que cancela la cita y libera su horario. Sin la ficha: el aviso
// al paciente va al correo guardado en la cita.
const CANCEL_MANAGED_APPOINTMENT_ACCESS: TableAccess = {
  "dynamodb:GetItem": ["APPOINTMENT#*", "ACCOUNT#*", "CLINIC#*", "USER#*"],
  "dynamodb:UpdateItem": ["APPOINTMENT#*"],
  "dynamodb:DeleteItem": ["SLOT#*"],
};
// La lista y la búsqueda de pacientes (docs/spec/patient-records): el plan de
// la cuenta por su clave (la sede, en las rutas de sede, ya la da
// CLINIC_ROUTE_ACCESS). Las fichas de la cuenta y las citas de cada paciente,
// en los índices.
const PATIENT_LIST_ACCESS: TableAccess = {
  "dynamodb:GetItem": ["ACCOUNT#*"],
};
// La ficha de un paciente: el plan, la ficha, y la sede y el médico de cada
// cita del historial, por su clave. Las citas del paciente, en GSI2.
const PATIENT_RECORD_ACCESS: TableAccess = {
  "dynamodb:GetItem": ["ACCOUNT#*", "PATIENT#*", "CLINIC#*", "USER#*"],
};
// Editar la ficha: el plan y la ficha, que se cambia sólo si sigue siendo de
// la cuenta. Las citas del paciente, en GSI2. La sede del alcance la lee la
// policy en la ruta de sede; la de organización no lee sedes.
const PATIENT_EDIT_ACCESS: TableAccess = {
  "dynamodb:GetItem": ["ACCOUNT#*", "PATIENT#*"],
  "dynamodb:UpdateItem": ["PATIENT#*"],
};
// Reservar: lo que lee el portal, más el plan de la cuenta, la ficha por su
// documento y los ítems de la transacción de la spec 1.
const RESERVE_APPOINTMENT_ACCESS: TableAccess = {
  "dynamodb:GetItem": [
    "CLINIC#*",
    "USER#*",
    "ACCOUNT#*",
    "PATIENT_DOCUMENT#*",
    // El uso del mes, para los avisos al dueño (booking-cap-emails).
    "BOOKINGS#*",
  ],
  "dynamodb:PutItem": [
    "PATIENT#*",
    "PATIENT_DOCUMENT#*",
    "SLOT#*",
    "APPOINTMENT#*",
    "MISSED_BOOKINGS#*",
  ],
  "dynamodb:UpdateItem": ["BOOKINGS#*"],
  "dynamodb:ConditionCheckItem": ["PATIENT_DOCUMENT#*"],
  // Con el link cerrado, registra la reserva perdida (booking-closed-link).
  "dynamodb:Query": ["MISSED_BOOKINGS#*"],
};
// El estado del link: la sede, el plan y las reservas del mes de la cuenta.
const BOOKING_STATUS_ACCESS: TableAccess = {
  "dynamodb:GetItem": ["CLINIC#*", "ACCOUNT#*", "BOOKINGS#*"],
};
// La reserva perdida: además del estado, los médicos de la sede (como el
// portal) y las reservas perdidas del día.
const RECORD_MISSED_BOOKING_ACCESS: TableAccess = {
  "dynamodb:GetItem": ["CLINIC#*", "USER#*", "ACCOUNT#*", "BOOKINGS#*"],
  "dynamodb:Query": ["MISSED_BOOKINGS#*"],
  "dynamodb:PutItem": ["MISSED_BOOKINGS#*"],
};
// La tarjeta de uso de Inicio de la sede: el plan, las reservas del mes y las
// reservas perdidas del mes de la cuenta.
const BOOKING_USAGE_ACCESS: TableAccess = {
  "dynamodb:GetItem": ["ACCOUNT#*", "BOOKINGS#*"],
  "dynamodb:Query": ["MISSED_BOOKINGS#*"],
};
// El número de la sede para sus pacientes (docs/spec/clinic-patient-contact):
// sólo el ítem de la sede, que la policy ya puede leer.
const UPDATE_CLINIC_PHONE_ACCESS: TableAccess = {
  "dynamodb:UpdateItem": ["CLINIC#*"],
};
// Las citas de hoy de la sede: el paciente y el nombre del médico de cada
// una, por su clave (docs/spec/clinic-today). Del índice, sólo la sede.
const TODAY_APPOINTMENTS_ACCESS: TableAccess = {
  "dynamodb:GetItem": ["PATIENT#*", "USER#*"],
};
// Las métricas de la sede: el plan de la cuenta; lo demás, del índice.
const CLINIC_METRICS_ACCESS: TableAccess = {
  "dynamodb:GetItem": ["ACCOUNT#*"],
};
const REQUEST_SIGN_UP_CODE_ACCESS: TableAccess = {
  "dynamodb:PutItem": ["SIGN_UP_CODE#*", "SIGN_UP_NOTICE#*"],
  "dynamodb:UpdateItem": ["EMAIL_SEND_ATTEMPTS#*"],
};
const CONFIRM_SIGN_UP_ACCESS: TableAccess = {
  "dynamodb:GetItem": ["SIGN_UP_VERIFICATION#*"],
  "dynamodb:PutItem": ["USER#*", "ACCOUNT#*"],
  "dynamodb:DeleteItem": ["SIGN_UP_VERIFICATION#*"],
};
const SIGN_IN_ACCESS: TableAccess = {
  "dynamodb:UpdateItem": ["SIGN_IN_ATTEMPTS#*"],
};
// Recuperar la contraseña (docs/spec/password-reset): el enlace pendiente,
// cada uno con su límite por IP.
const REQUEST_PASSWORD_RESET_ACCESS: TableAccess = {
  "dynamodb:PutItem": ["PASSWORD_RESET#*"],
  "dynamodb:UpdateItem": ["PASSWORD_RESET_SEND_ATTEMPTS#*"],
};
const RESET_PASSWORD_ACCESS: TableAccess = {
  "dynamodb:GetItem": ["USER#*"],
  "dynamodb:DeleteItem": ["PASSWORD_RESET#*"],
  "dynamodb:UpdateItem": ["PASSWORD_RESET_ATTEMPTS#*"],
};
const VERIFY_SIGN_UP_CODE_ACCESS: TableAccess = {
  "dynamodb:PutItem": ["SIGN_UP_VERIFICATION#*"],
  "dynamodb:UpdateItem": ["SIGN_UP_CODE#*", "SIGN_UP_VERIFY_ATTEMPTS#*"],
  "dynamodb:DeleteItem": ["SIGN_UP_CODE#*"],
};

// Lo que lee toda ruta privada: la policy busca el usuario por su `sub` en GSI2
// y lee su partición, con sus memberships.
const SESSION_ACCESS: TableAccess = { "dynamodb:Query": ["USER#*"] };
// La policy lee la sede para heredar el rol de su organización.
const CLINIC_ROUTE_ACCESS: TableAccess = { "dynamodb:GetItem": ["CLINIC#*"] };
// La cuenta y su plan están en la misma partición: una sola consulta.
// Y los datos personales, del ítem del usuario.
const ME_ACCESS: TableAccess = {
  "dynamodb:Query": ["ACCOUNT#*"],
  "dynamodb:GetItem": ["USER#*"],
};
// De quién es la cuenta; la organización, su sede, las memberships del dueño
// (en su partición), su nombre (en su propia partición) y el registro del pedido,
// en una transacción; y la respuesta guardada si el pedido se repite.
const CREATE_ORGANIZATION_ACCESS: TableAccess = {
  "dynamodb:GetItem": ["ACCOUNT#*", "IDEMPOTENCY#*"],
  "dynamodb:PutItem": [
    "ORG#*",
    "CLINIC#*",
    "USER#*",
    "ORG_NAME#*",
    "IDEMPOTENCY#*",
  ],
};
// De quién es la cuenta; si ya tiene organizaciones sale del índice. La
// organización, la membership ADMIN y el nombre, en una transacción.
const CREATE_ACCOUNT_ORGANIZATION_ACCESS: TableAccess = {
  "dynamodb:GetItem": ["ACCOUNT#*"],
  "dynamodb:PutItem": ["ORG#*", "USER#*", "ORG_NAME#*"],
};
// Las organizaciones y las sedes sueltas por su id; las sedes de cada
// organización salen del índice.
const LIST_MEMBERSHIPS_ACCESS: TableAccess = {
  "dynamodb:GetItem": ["ORG#*", "CLINIC#*"],
};
// El horario del médico en la sede, en su partición. La policy lee además la
// sede (CLINIC_ROUTE_ACCESS) para heredar el rol de su organización.
const SAVE_SCHEDULE_ACCESS: TableAccess = { "dynamodb:PutItem": ["USER#*"] };
const GET_SCHEDULE_ACCESS: TableAccess = { "dynamodb:GetItem": ["USER#*"] };
// Las especialidades del médico en su membership de la sede
// (docs/spec/doctor-specialties). La sede, para saber si es administrador de
// su organización, ya la puede leer la policy de toda ruta de sede.
const GET_MY_SPECIALTIES_ACCESS: TableAccess = {
  "dynamodb:GetItem": ["USER#*"],
};
const UPDATE_MY_SPECIALTIES_ACCESS: TableAccess = {
  "dynamodb:UpdateItem": ["USER#*"],
};
// El nombre de cada organización; sus sedes salen del índice.
const LIST_ORGANIZATIONS_ACCESS: TableAccess = {
  "dynamodb:GetItem": ["ORG#*"],
};
// De quién es la cuenta, si ya tiene plan, y el plan nuevo.
const SET_SUBSCRIPTION_ACCESS: TableAccess = {
  "dynamodb:GetItem": ["ACCOUNT#*"],
  "dynamodb:PutItem": ["ACCOUNT#*"],
};
// Lo mismo que lee GET /api/me para calcular el paso, y la fecha en que
// terminó, en el ítem del usuario.
const COMPLETE_ONBOARDING_ACCESS: TableAccess = {
  "dynamodb:Query": ["ACCOUNT#*"],
  "dynamodb:GetItem": ["USER#*"],
  "dynamodb:UpdateItem": ["USER#*"],
};
const UPDATE_PROFILE_ACCESS: TableAccess = {
  "dynamodb:UpdateItem": ["USER#*"],
};

export interface BackendStackProps extends StackProps {
  hostedZoneId: string;
  zoneName: string;
  apiDomainName: string;
  frontendUrl: string;
  emailFrom: string;
  termsAcceptanceRequired: boolean;
}

export class BackendStack extends Stack {
  constructor(scope: Construct, id: string, props: BackendStackProps) {
    super(scope, id, props);

    const hostedZone = route53.HostedZone.fromHostedZoneAttributes(
      this,
      "HostedZone",
      { hostedZoneId: props.hostedZoneId, zoneName: props.zoneName },
    );

    const healthFunction = new lambda.Function(this, "HealthFunction", {
      description: "Answers the health check, confirming the API is up.",
      runtime: lambda.Runtime.NODEJS_22_X,
      architecture: lambda.Architecture.ARM_64,
      handler: "index.handler",
      code: lambda.Code.fromInline(HEALTH_RESPONSE_HANDLER),
    });

    const authentication = new Authentication(this, "Authentication");
    const apiGateway = new ApiGateway(this, "ApiGateway", {
      hostedZone,
      domainName: props.apiDomainName,
      userPool: authentication.userPool,
      platformClientId: authentication.platformClient.userPoolClientId,
    });
    new RateLimits(this, "RateLimits", { api: apiGateway.api });
    const database = new DynamoTables(this, "Database");
    const emailTemplates = new SignUpEmailTemplates(
      this,
      "SignUpEmailTemplates",
    );

    // SES autoriza el envío con plantilla como `ses:SendTemplatedEmail`, y en el
    // sandbox también sobre la identidad del destinatario: por eso
    // `identity/*`, y la condición acota el remitente.
    const anyIdentity = this.formatArn({
      service: "ses",
      resource: "identity",
      resourceName: "*",
    });
    const sendEmailWithTemplates = (templates: SignUpEmailTemplate[]) =>
      new iam.PolicyStatement({
        actions: ["ses:SendTemplatedEmail"],
        resources: [anyIdentity, ...templates.map(({ arn }) => arn)],
        conditions: {
          StringEquals: { "ses:FromAddress": senderAddressOf(props.emailFrom) },
        },
      });

    const requestSignUpCodeFunction = this.subdomainFunction(
      "users",
      "RequestSignUpCodeFunction",
      "request-sign-up-code",
      "Sends the 6-digit sign-up code, or a notice when the email already has an account.",
      {
        TABLE_NAME: database.table.tableName,
        FRONTEND_URL: props.frontendUrl,
        EMAIL_FROM: props.emailFrom,
        ACCOUNT_EXISTS_TEMPLATE: emailTemplates.accountExists.name,
        SIGN_UP_CODE_TEMPLATE: emailTemplates.signUpCode.name,
      },
    );
    grantTableAccess(
      requestSignUpCodeFunction,
      database.table,
      REQUEST_SIGN_UP_CODE_ACCESS,
    );
    grantIndexQuery(
      requestSignUpCodeFunction,
      database.table,
      USER_EMAIL_INDEX,
    );
    requestSignUpCodeFunction.addToRolePolicy(
      sendEmailWithTemplates([
        emailTemplates.signUpCode,
        emailTemplates.accountExists,
      ]),
    );
    requestSignUpCodeFunction.node.addDependency(emailTemplates);

    const verifySignUpCodeFunction = this.subdomainFunction(
      "users",
      "VerifySignUpCodeFunction",
      "verify-sign-up-code",
      "Verifies the sign-up code and returns a verification token.",
      { TABLE_NAME: database.table.tableName },
    );
    grantTableAccess(
      verifySignUpCodeFunction,
      database.table,
      VERIFY_SIGN_UP_CODE_ACCESS,
    );

    const confirmSignUpFunction = this.subdomainFunction(
      "users",
      "ConfirmSignUpFunction",
      "confirm-sign-up",
      "Creates the account from the verification token and password, and signs the user in.",
      {
        TABLE_NAME: database.table.tableName,
        USER_POOL_ID: authentication.userPool.userPoolId,
        PLATFORM_CLIENT_ID: authentication.platformClient.userPoolClientId,
        TERMS_ACCEPTANCE_REQUIRED: String(props.termsAcceptanceRequired),
      },
    );
    grantTableAccess(
      confirmSignUpFunction,
      database.table,
      CONFIRM_SIGN_UP_ACCESS,
    );
    grantIndexQuery(confirmSignUpFunction, database.table, USER_EMAIL_INDEX);
    authentication.userPool.grant(
      confirmSignUpFunction,
      "cognito-idp:AdminCreateUser",
      "cognito-idp:AdminSetUserPassword",
      "cognito-idp:AdminDeleteUser",
      "cognito-idp:AdminInitiateAuth",
      "cognito-idp:DescribeUserPoolClient",
    );

    const signInFunction = this.subdomainFunction(
      "users",
      "SignInFunction",
      "sign-in",
      "Signs a confirmed user in with email and password, and returns the Cognito tokens.",
      {
        TABLE_NAME: database.table.tableName,
        USER_POOL_ID: authentication.userPool.userPoolId,
        PLATFORM_CLIENT_ID: authentication.platformClient.userPoolClientId,
      },
    );
    grantTableAccess(signInFunction, database.table, SIGN_IN_ACCESS);
    grantIndexQuery(signInFunction, database.table, USER_COGNITO_SUB_INDEX);
    authentication.userPool.grant(
      signInFunction,
      "cognito-idp:AdminInitiateAuth",
      "cognito-idp:DescribeUserPoolClient",
    );

    const requestPasswordResetFunction = this.subdomainFunction(
      "users",
      "RequestPasswordResetFunction",
      "request-password-reset",
      "Sends the link to create a new password when the email has an account.",
      {
        TABLE_NAME: database.table.tableName,
        FRONTEND_URL: props.frontendUrl,
        EMAIL_FROM: props.emailFrom,
        PASSWORD_RESET_TEMPLATE: emailTemplates.passwordReset.name,
      },
    );
    grantTableAccess(
      requestPasswordResetFunction,
      database.table,
      REQUEST_PASSWORD_RESET_ACCESS,
    );
    // Sólo los correos: la ruta es pública y GSI1 también agrupa sedes.
    grantIndexQuery(
      requestPasswordResetFunction,
      database.table,
      USER_EMAIL_INDEX,
      ["USER_EMAIL#*"],
    );
    requestPasswordResetFunction.addToRolePolicy(
      sendEmailWithTemplates([emailTemplates.passwordReset]),
    );
    requestPasswordResetFunction.node.addDependency(emailTemplates);

    const resetPasswordFunction = this.subdomainFunction(
      "users",
      "ResetPasswordFunction",
      "reset-password",
      "Saves the new password from a reset link and signs the user out everywhere.",
      {
        TABLE_NAME: database.table.tableName,
        USER_POOL_ID: authentication.userPool.userPoolId,
      },
    );
    grantTableAccess(
      resetPasswordFunction,
      database.table,
      RESET_PASSWORD_ACCESS,
    );
    authentication.userPool.grant(
      resetPasswordFunction,
      "cognito-idp:AdminSetUserPassword",
      "cognito-idp:AdminUserGlobalSignOut",
    );

    const sessionEnvironment = {
      USER_POOL_ID: authentication.userPool.userPoolId,
      PLATFORM_CLIENT_ID: authentication.platformClient.userPoolClientId,
    };

    const refreshSessionFunction = this.subdomainFunction(
      "users",
      "RefreshSessionFunction",
      "refresh-session",
      "Returns new ID and access tokens for a valid refresh token.",
      sessionEnvironment,
    );
    const signOutFunction = this.subdomainFunction(
      "users",
      "SignOutFunction",
      "sign-out",
      "Signs the user out of one device by revoking its refresh token.",
      sessionEnvironment,
    );
    for (const sessionFunction of [refreshSessionFunction, signOutFunction]) {
      authentication.userPool.grant(
        sessionFunction,
        "cognito-idp:DescribeUserPoolClient",
      );
    }

    const signUpResource =
      apiGateway.api.root.resourceForPath("api/auth/sign-up");
    const signUpCodeResource = signUpResource.addResource("code");
    signUpCodeResource.addMethod(
      "POST",
      new apigateway.LambdaIntegration(requestSignUpCodeFunction),
    );
    signUpCodeResource
      .addResource("verify")
      .addMethod(
        "POST",
        new apigateway.LambdaIntegration(verifySignUpCodeFunction),
      );
    signUpResource
      .addResource("confirm")
      .addMethod(
        "POST",
        new apigateway.LambdaIntegration(confirmSignUpFunction),
      );
    const authResource = apiGateway.api.root.resourceForPath("api/auth");
    authResource
      .addResource("sign-in")
      .addMethod("POST", new apigateway.LambdaIntegration(signInFunction));
    authResource
      .resourceForPath("token/refresh")
      .addMethod(
        "POST",
        new apigateway.LambdaIntegration(refreshSessionFunction),
      );
    authResource
      .addResource("sign-out")
      .addMethod("POST", new apigateway.LambdaIntegration(signOutFunction));
    const passwordResetResource = authResource.addResource("password-reset");
    passwordResetResource.addMethod(
      "POST",
      new apigateway.LambdaIntegration(requestPasswordResetFunction),
    );
    passwordResetResource
      .addResource("confirm")
      .addMethod(
        "POST",
        new apigateway.LambdaIntegration(resetPasswordFunction),
      );
    // El portal de reservas: rutas públicas, sólo con la clave de API
    // (docs/spec/booking-portal-read).
    const getBookingClinicFunction = this.subdomainFunction(
      "appointments",
      "GetBookingClinicFunction",
      "get-booking-clinic",
      "Returns a clinic and the doctors who take bookings there.",
      { TABLE_NAME: database.table.tableName },
    );
    const getDoctorSlotsFunction = this.subdomainFunction(
      "appointments",
      "GetDoctorSlotsFunction",
      "get-doctor-slots",
      "Returns the free slots of a doctor in a clinic, day by day.",
      { TABLE_NAME: database.table.tableName },
    );
    const bookingClinicResource = apiGateway.api.root.resourceForPath(
      "api/booking/clinics/{clinicId}",
    );
    bookingClinicResource.addMethod(
      "GET",
      new apigateway.LambdaIntegration(getBookingClinicFunction),
    );
    bookingClinicResource
      .resourceForPath("doctors/{doctorUserId}/slots")
      .addMethod(
        "GET",
        new apigateway.LambdaIntegration(getDoctorSlotsFunction),
      );
    for (const bookingFunction of [
      getBookingClinicFunction,
      getDoctorSlotsFunction,
    ]) {
      grantTableAccess(
        bookingFunction,
        database.table,
        BOOKING_PORTAL_READ_ACCESS,
      );
      // Son las Lambdas más expuestas: del índice, sólo las particiones de
      // las sedes, nunca las fichas ni los usuarios.
      grantIndexQuery(bookingFunction, database.table, ORGANIZATION_INDEX, [
        "CLINIC#*",
      ]);
    }

    const reserveAppointmentFunction = this.subdomainFunction(
      "appointments",
      "ReserveAppointmentFunction",
      "reserve-appointment",
      "Books an appointment from the booking portal, emails the patient and warns the owner near the monthly cap.",
      {
        TABLE_NAME: database.table.tableName,
        EMAIL_FROM: props.emailFrom,
        APPOINTMENT_CONFIRMED_TEMPLATE:
          emailTemplates.appointmentConfirmed.name,
        MONTHLY_CAP_WARNING_TEMPLATE: emailTemplates.monthlyCapWarning.name,
        MONTHLY_CAP_REACHED_TEMPLATE: emailTemplates.monthlyCapReached.name,
        FRONTEND_URL: props.frontendUrl,
      },
    );
    // El link de autogestión: el token va en el cuerpo, no en la ruta.
    const getManagedAppointmentFunction = this.subdomainFunction(
      "appointments",
      "GetManagedAppointmentFunction",
      "get-managed-appointment",
      "Returns the appointment of a self-management link.",
      { TABLE_NAME: database.table.tableName },
    );
    apiGateway.api.root
      .resourceForPath("api/booking/manage")
      .addMethod(
        "POST",
        new apigateway.LambdaIntegration(getManagedAppointmentFunction),
      );
    grantTableAccess(
      getManagedAppointmentFunction,
      database.table,
      GET_MANAGED_APPOINTMENT_ACCESS,
    );

    // Los horarios para reprogramar y si queda alguno: sólo leen.
    for (const [functionName, handlerName, routePath, description] of [
      [
        "GetRescheduleSlotsFunction",
        "get-reschedule-slots",
        "api/booking/manage/slots",
        "Returns the free slots to reschedule an appointment from its link.",
      ],
      [
        "HasRescheduleSlotsFunction",
        "has-reschedule-slots",
        "api/booking/manage/has-slots",
        "Tells whether the doctor has a free slot to reschedule an appointment from its link.",
      ],
    ] as const) {
      const slotsFunction = this.subdomainFunction(
        "appointments",
        functionName,
        handlerName,
        description,
        { TABLE_NAME: database.table.tableName },
      );
      apiGateway.api.root
        .resourceForPath(routePath)
        .addMethod("POST", new apigateway.LambdaIntegration(slotsFunction));
      grantTableAccess(slotsFunction, database.table, RESCHEDULE_SLOTS_ACCESS);
      // Del índice, sólo las citas de las sedes, como el portal.
      grantIndexQuery(slotsFunction, database.table, ORGANIZATION_INDEX, [
        "CLINIC#*",
      ]);
    }

    const rescheduleManagedAppointmentFunction = this.subdomainFunction(
      "appointments",
      "RescheduleManagedAppointmentFunction",
      "reschedule-managed-appointment",
      "Reschedules an appointment from its self-management link and emails the patient and the doctor.",
      {
        TABLE_NAME: database.table.tableName,
        EMAIL_FROM: props.emailFrom,
        APPOINTMENT_RESCHEDULED_PATIENT_TEMPLATE:
          emailTemplates.appointmentRescheduledPatient.name,
        APPOINTMENT_RESCHEDULED_DOCTOR_TEMPLATE:
          emailTemplates.appointmentRescheduledDoctor.name,
        FRONTEND_URL: props.frontendUrl,
      },
    );
    apiGateway.api.root
      .resourceForPath("api/booking/manage/reschedule")
      .addMethod(
        "POST",
        new apigateway.LambdaIntegration(rescheduleManagedAppointmentFunction),
      );
    grantTableAccess(
      rescheduleManagedAppointmentFunction,
      database.table,
      RESCHEDULE_MANAGED_APPOINTMENT_ACCESS,
    );
    grantIndexQuery(
      rescheduleManagedAppointmentFunction,
      database.table,
      ORGANIZATION_INDEX,
      ["CLINIC#*"],
    );
    // Sin las plantillas creadas, el primer aviso fallaría.
    rescheduleManagedAppointmentFunction.node.addDependency(emailTemplates);
    rescheduleManagedAppointmentFunction.addToRolePolicy(
      sendEmailWithTemplates([
        emailTemplates.appointmentRescheduledPatient,
        emailTemplates.appointmentRescheduledDoctor,
      ]),
    );

    const cancelManagedAppointmentFunction = this.subdomainFunction(
      "appointments",
      "CancelManagedAppointmentFunction",
      "cancel-managed-appointment",
      "Cancels an appointment from its self-management link and emails the patient and the doctor.",
      {
        TABLE_NAME: database.table.tableName,
        EMAIL_FROM: props.emailFrom,
        APPOINTMENT_CANCELLED_PATIENT_TEMPLATE:
          emailTemplates.appointmentCancelledPatient.name,
        APPOINTMENT_CANCELLED_DOCTOR_TEMPLATE:
          emailTemplates.appointmentCancelledDoctor.name,
        FRONTEND_URL: props.frontendUrl,
      },
    );
    apiGateway.api.root
      .resourceForPath("api/booking/manage/cancel")
      .addMethod(
        "POST",
        new apigateway.LambdaIntegration(cancelManagedAppointmentFunction),
      );
    grantTableAccess(
      cancelManagedAppointmentFunction,
      database.table,
      CANCEL_MANAGED_APPOINTMENT_ACCESS,
    );
    // Sin las plantillas creadas, el primer aviso fallaría.
    cancelManagedAppointmentFunction.node.addDependency(emailTemplates);
    cancelManagedAppointmentFunction.addToRolePolicy(
      sendEmailWithTemplates([
        emailTemplates.appointmentCancelledPatient,
        emailTemplates.appointmentCancelledDoctor,
      ]),
    );

    apiGateway.api.root
      .resourceForPath("api/booking/appointments")
      .addMethod(
        "POST",
        new apigateway.LambdaIntegration(reserveAppointmentFunction),
      );
    grantTableAccess(
      reserveAppointmentFunction,
      database.table,
      RESERVE_APPOINTMENT_ACCESS,
    );
    grantIndexQuery(
      reserveAppointmentFunction,
      database.table,
      ORGANIZATION_INDEX,
      ["CLINIC#*"],
    );
    reserveAppointmentFunction.addToRolePolicy(
      sendEmailWithTemplates([
        emailTemplates.appointmentConfirmed,
        emailTemplates.monthlyCapWarning,
        emailTemplates.monthlyCapReached,
      ]),
    );

    // El link cerrado (docs/spec/booking-closed-link).
    const getBookingStatusFunction = this.subdomainFunction(
      "appointments",
      "GetBookingStatusFunction",
      "get-booking-status",
      "Tells whether a clinic's booking link takes bookings, and its contact when it does not.",
      { TABLE_NAME: database.table.tableName },
    );
    const recordMissedBookingFunction = this.subdomainFunction(
      "appointments",
      "RecordMissedBookingFunction",
      "record-missed-booking",
      "Records a patient who found the booking link closed.",
      { TABLE_NAME: database.table.tableName },
    );
    bookingClinicResource
      .addResource("status")
      .addMethod(
        "GET",
        new apigateway.LambdaIntegration(getBookingStatusFunction),
      );
    bookingClinicResource
      .addResource("missed-bookings")
      .addMethod(
        "POST",
        new apigateway.LambdaIntegration(recordMissedBookingFunction),
      );
    grantTableAccess(
      getBookingStatusFunction,
      database.table,
      BOOKING_STATUS_ACCESS,
    );
    grantTableAccess(
      recordMissedBookingFunction,
      database.table,
      RECORD_MISSED_BOOKING_ACCESS,
    );
    grantIndexQuery(
      recordMissedBookingFunction,
      database.table,
      ORGANIZATION_INDEX,
      ["CLINIC#*"],
    );

    const meFunction = this.subdomainFunction(
      "users",
      "MeFunction",
      "me",
      "Returns the signed-in user, their account and their onboarding step.",
      { TABLE_NAME: database.table.tableName },
    );
    this.addPrivateRoute(
      apiGateway,
      database.table,
      "api/me",
      "GET",
      meFunction,
      { confirmed: false, onboardingCompleted: false },
      ME_ACCESS,
    );

    const updateProfileFunction = this.subdomainFunction(
      "users",
      "UpdateProfileFunction",
      "update-profile",
      "Saves the signed-in user's personal data.",
      { TABLE_NAME: database.table.tableName },
    );
    this.addPrivateRoute(
      apiGateway,
      database.table,
      "api/users/me",
      "PUT",
      updateProfileFunction,
      { onboardingCompleted: false },
      UPDATE_PROFILE_ACCESS,
    );

    // Cambiar la contraseña desde «Mi perfil» (docs/spec/change-password):
    // sólo Cognito, sin tabla más allá de la policy.
    const changePasswordFunction = this.subdomainFunction(
      "users",
      "ChangePasswordFunction",
      "change-password",
      "Changes the signed-in user's password, signs them out everywhere and returns a new session.",
      {
        TABLE_NAME: database.table.tableName,
        USER_POOL_ID: authentication.userPool.userPoolId,
        PLATFORM_CLIENT_ID: authentication.platformClient.userPoolClientId,
      },
    );
    this.addPrivateRoute(
      apiGateway,
      database.table,
      "api/users/me/password",
      "POST",
      changePasswordFunction,
      {},
      {},
    );
    authentication.userPool.grant(
      changePasswordFunction,
      "cognito-idp:AdminInitiateAuth",
      "cognito-idp:AdminSetUserPassword",
      "cognito-idp:AdminUserGlobalSignOut",
      "cognito-idp:DescribeUserPoolClient",
    );

    const completeOnboardingFunction = this.subdomainFunction(
      "users",
      "CompleteOnboardingFunction",
      "complete-onboarding",
      "Records that the signed-in user finished the onboarding.",
      { TABLE_NAME: database.table.tableName },
    );
    this.addPrivateRoute(
      apiGateway,
      database.table,
      "api/users/me/onboarding/complete",
      "POST",
      completeOnboardingFunction,
      { onboardingCompleted: false },
      COMPLETE_ONBOARDING_ACCESS,
    );

    const setSubscriptionFunction = this.subdomainFunction(
      "accounts",
      "SetSubscriptionFunction",
      "set-subscription",
      "Saves the plan of the signed-in user's account.",
      { TABLE_NAME: database.table.tableName },
    );
    this.addPrivateRoute(
      apiGateway,
      database.table,
      "api/accounts/me/subscription",
      "PUT",
      setSubscriptionFunction,
      { onboardingCompleted: false },
      SET_SUBSCRIPTION_ACCESS,
    );

    const createOrganizationFunction = this.subdomainFunction(
      "organizations",
      "CreateOrganizationFunction",
      "create-organization",
      "Creates an organization of the signed-in user's account with its first clinic.",
      { TABLE_NAME: database.table.tableName },
    );
    this.addPrivateRoute(
      apiGateway,
      database.table,
      "api/organizations",
      "POST",
      createOrganizationFunction,
      { onboardingCompleted: false },
      CREATE_ORGANIZATION_ACCESS,
    );

    const listOrganizationsFunction = this.subdomainFunction(
      "organizations",
      "ListOrganizationsFunction",
      "list-organizations",
      "Lists the signed-in user's organizations with their clinics.",
      { TABLE_NAME: database.table.tableName },
    );
    this.addPrivateRoute(
      apiGateway,
      database.table,
      "api/organizations",
      "GET",
      listOrganizationsFunction,
      { onboardingCompleted: false },
      LIST_ORGANIZATIONS_ACCESS,
    );
    grantIndexQuery(
      listOrganizationsFunction,
      database.table,
      ORGANIZATION_INDEX,
    );

    const createAccountOrganizationFunction = this.subdomainFunction(
      "organizations",
      "CreateAccountOrganizationFunction",
      "create-account-organization",
      "Creates an empty organization in the signed-in user's account.",
      { TABLE_NAME: database.table.tableName },
    );
    this.addPrivateRoute(
      apiGateway,
      database.table,
      "api/accounts/me/organizations",
      "POST",
      createAccountOrganizationFunction,
      {},
      CREATE_ACCOUNT_ORGANIZATION_ACCESS,
    );
    grantIndexQuery(
      createAccountOrganizationFunction,
      database.table,
      ORGANIZATION_INDEX,
    );

    const listMembershipsFunction = this.subdomainFunction(
      "organizations",
      "ListMembershipsFunction",
      "list-memberships",
      "Lists the organizations and clinics the signed-in user can enter.",
      { TABLE_NAME: database.table.tableName },
    );
    this.addPrivateRoute(
      apiGateway,
      database.table,
      "api/users/me/memberships",
      "GET",
      listMembershipsFunction,
      {},
      LIST_MEMBERSHIPS_ACCESS,
    );
    grantIndexQuery(
      listMembershipsFunction,
      database.table,
      ORGANIZATION_INDEX,
    );

    // Sólo el administrador de la organización; las sedes, sus médicos y sus
    // horarios salen del índice, sin tocar la tabla base.
    const getOrganizationSummaryFunction = this.subdomainFunction(
      "organizations",
      "GetOrganizationSummaryFunction",
      "get-organization-summary",
      "Counts the clinics and the doctors of an organization.",
      { TABLE_NAME: database.table.tableName },
    );
    this.addPrivateRoute(
      apiGateway,
      database.table,
      "api/organizations/{resourceId}/summary",
      "GET",
      getOrganizationSummaryFunction,
      { member: true, resourceType: "ORGANIZATION", roles: ["ADMIN"] },
    );
    grantIndexQuery(
      getOrganizationSummaryFunction,
      database.table,
      ORGANIZATION_INDEX,
    );

    // Usuarios de la sede y de la organización (docs/spec/user-invitations):
    // sólo `ADMIN` del recurso. Las listas leen las membership del índice y a
    // cada persona por su clave; la de la organización, también sus sedes en
    // el índice y el nombre de cada una. La búsqueda, lo que dice su entrada.
    for (const route of [
      {
        id: "ListClinicUsersFunction",
        handlerName: "list-clinic-users",
        description: "Lists the members of a clinic.",
        path: "api/clinics/{resourceId}/users",
        method: "GET",
        resourceType: "CLINIC",
        access: { "dynamodb:GetItem": ["USER#*"] },
        index: ["CLINIC#*"],
      },
      {
        id: "ListOrganizationUsersFunction",
        handlerName: "list-organization-users",
        description:
          "Lists the people of an organization with their accesses to it and its clinics.",
        path: "api/organizations/{resourceId}/users",
        method: "GET",
        resourceType: "ORGANIZATION",
        access: { "dynamodb:GetItem": ["USER#*", "CLINIC#*"] },
        index: ["ORG#*", "CLINIC#*"],
      },
      {
        id: "LookupOrganizationUserFunction",
        handlerName: "lookup-organization-user",
        description:
          "Finds a person of the account by email, with their accesses and pending appointments.",
        path: "api/organizations/{resourceId}/users/lookup",
        method: "POST",
        resourceType: "ORGANIZATION",
        // El dueño de la cuenta, y las membership de la persona en su
        // partición (las mismas que lee la sesión).
        access: {
          "dynamodb:GetItem": ["ACCOUNT#*"],
          "dynamodb:Query": ["USER#*"],
        },
        // La persona por su correo, las sedes de la organización y las citas
        // de cada sede.
        index: ["ORG#*", "CLINIC#*", "USER_EMAIL#*"],
      },
    ] satisfies {
      id: string;
      handlerName: string;
      description: string;
      path: string;
      method: "GET" | "POST";
      resourceType: "CLINIC" | "ORGANIZATION";
      access: TableAccess;
      index: string[];
    }[]) {
      const usersFunction = this.subdomainFunction(
        "organizations",
        route.id,
        route.handlerName,
        route.description,
        { TABLE_NAME: database.table.tableName },
      );
      this.addPrivateRoute(
        apiGateway,
        database.table,
        route.path,
        route.method,
        usersFunction,
        { member: true, resourceType: route.resourceType, roles: ["ADMIN"] },
        route.access,
      );
      grantIndexQuery(
        usersFunction,
        database.table,
        ORGANIZATION_INDEX,
        route.index,
      );
    }

    // Invitar a una sede y a la organización (docs/spec/user-invitations):
    // sólo `ADMIN` del recurso, también heredado en la sede.
    // - La tabla: el dueño de la cuenta, la persona por su correo (GSI1) y sus
    //   membership (su partición); escribe a la persona nueva y sus membership
    //   en `USER#`, y la invitación, que retira si el correo falla. La de la
    //   organización lee además sus sedes y sus nombres, y las citas
    //   pendientes de cada una (GSI1), y quita las membership de médico al
    //   bajar a un administrador.
    // - Cognito: crea el usuario sin contraseña del invitado, lo borra si la
    //   transacción no se guarda, y reconoce el suelto de un pedido que falló.
    // `Query` en `USER#*` ya viene con toda ruta privada (la sesión): aquí lee
    // las membership de la persona invitada. `DeleteItem` en `USER#*` alcanza a
    // toda la partición del usuario, porque IAM no acota por `SK`: el código
    // sólo borra membership de médico, condicionadas a ese rol.
    for (const route of [
      {
        id: "InviteClinicUserFunction",
        handlerName: "invite-clinic-user",
        description:
          "Invites a person to a clinic: creates them if the email is new, gives them access and emails the link.",
        path: "api/clinics/{resourceId}/invitations",
        resourceType: "CLINIC",
        access: {
          "dynamodb:GetItem": ["ACCOUNT#*"],
          "dynamodb:Query": ["USER#*"],
          "dynamodb:PutItem": ["USER#*", "INVITATION#*"],
          "dynamodb:DeleteItem": ["INVITATION#*"],
        },
        index: ["USER_EMAIL#*"],
      },
      {
        id: "InviteOrganizationUserFunction",
        handlerName: "invite-organization-user",
        description:
          "Invites a person to an organization, promoting or demoting its administrators.",
        path: "api/organizations/{resourceId}/invitations",
        resourceType: "ORGANIZATION",
        access: {
          "dynamodb:GetItem": ["ACCOUNT#*", "ORG#*", "CLINIC#*"],
          "dynamodb:Query": ["USER#*"],
          "dynamodb:PutItem": ["USER#*", "INVITATION#*"],
          "dynamodb:DeleteItem": ["USER#*", "INVITATION#*"],
        },
        index: ["USER_EMAIL#*", "ORG#*", "CLINIC#*"],
      },
    ] satisfies {
      id: string;
      handlerName: string;
      description: string;
      path: string;
      resourceType: "CLINIC" | "ORGANIZATION";
      access: TableAccess;
      index: string[];
    }[]) {
      const inviteFunction = this.subdomainFunction(
        "organizations",
        route.id,
        route.handlerName,
        route.description,
        {
          TABLE_NAME: database.table.tableName,
          USER_POOL_ID: authentication.userPool.userPoolId,
          FRONTEND_URL: props.frontendUrl,
          EMAIL_FROM: props.emailFrom,
          INVITATION_TEMPLATE: emailTemplates.userInvitation.name,
        },
      );
      this.addPrivateRoute(
        apiGateway,
        database.table,
        route.path,
        "POST",
        inviteFunction,
        { member: true, resourceType: route.resourceType, roles: ["ADMIN"] },
        route.access,
      );
      grantIndexQuery(
        inviteFunction,
        database.table,
        ORGANIZATION_INDEX,
        route.index,
      );
      authentication.userPool.grant(
        inviteFunction,
        "cognito-idp:AdminCreateUser",
        "cognito-idp:AdminDeleteUser",
        "cognito-idp:AdminGetUser",
      );
      inviteFunction.addToRolePolicy(
        sendEmailWithTemplates([emailTemplates.userInvitation]),
      );
      inviteFunction.node.addDependency(emailTemplates);
    }

    // Pacientes: una Lambda por ruta, porque la policy va en la función; el
    // mismo código sirve a la sede y a la organización.
    for (const { id, handlerName, description, path, method } of [
      {
        id: "ListClinicPatientsFunction",
        handlerName: "list-patients",
        description: "Lists the patients of a clinic.",
        path: "api/clinics/{resourceId}/patients",
        method: "GET",
      },
      {
        id: "ListOrganizationPatientsFunction",
        handlerName: "list-patients",
        description: "Lists the patients of an organization.",
        path: "api/organizations/{resourceId}/patients",
        method: "GET",
      },
      {
        id: "SearchClinicPatientsFunction",
        handlerName: "search-patients",
        description: "Searches the patients of a clinic.",
        path: "api/clinics/{resourceId}/patients/search",
        method: "POST",
      },
      {
        id: "SearchOrganizationPatientsFunction",
        handlerName: "search-patients",
        description: "Searches the patients of an organization.",
        path: "api/organizations/{resourceId}/patients/search",
        method: "POST",
      },
    ] as const) {
      const patientsFunction = this.subdomainFunction(
        "appointments",
        id,
        handlerName,
        description,
        { TABLE_NAME: database.table.tableName },
      );
      this.addPrivateRoute(
        apiGateway,
        database.table,
        path,
        method,
        patientsFunction,
        {
          member: true,
          resourceType: path.startsWith("api/clinics/")
            ? "CLINIC"
            : "ORGANIZATION",
        },
        PATIENT_LIST_ACCESS,
      );
      // GSI1: las fichas de la cuenta y, en las de organización, sus sedes.
      grantIndexQuery(patientsFunction, database.table, ORGANIZATION_INDEX, [
        "ACCOUNT#*",
        ...(path.startsWith("api/organizations/") ? ["ORG#*"] : []),
      ]);
      grantIndexQuery(patientsFunction, database.table, PATIENT_INDEX, [
        "PATIENT#*",
      ]);
    }

    // La ficha, en la sede y en la organización: el mismo código.
    for (const [id, path] of [
      [
        "GetClinicPatientFunction",
        "api/clinics/{resourceId}/patients/{patientId}",
      ],
      [
        "GetOrganizationPatientFunction",
        "api/organizations/{resourceId}/patients/{patientId}",
      ],
    ] as const) {
      const isOrganization = path.startsWith("api/organizations/");
      const patientFunction = this.subdomainFunction(
        "appointments",
        id,
        "get-patient",
        `Returns a patient's record, history and metrics in ${isOrganization ? "an organization" : "a clinic"}.`,
        { TABLE_NAME: database.table.tableName },
      );
      this.addPrivateRoute(
        apiGateway,
        database.table,
        path,
        "GET",
        patientFunction,
        {
          member: true,
          resourceType: isOrganization ? "ORGANIZATION" : "CLINIC",
        },
        PATIENT_RECORD_ACCESS,
      );
      if (isOrganization) {
        grantIndexQuery(patientFunction, database.table, ORGANIZATION_INDEX, [
          "ORG#*",
        ]);
      }
      grantIndexQuery(patientFunction, database.table, PATIENT_INDEX, [
        "PATIENT#*",
      ]);
    }

    // Editar la ficha, en la sede y en la organización: el mismo código.
    for (const [id, path] of [
      [
        "UpdateClinicPatientFunction",
        "api/clinics/{resourceId}/patients/{patientId}",
      ],
      [
        "UpdateOrganizationPatientFunction",
        "api/organizations/{resourceId}/patients/{patientId}",
      ],
    ] as const) {
      const isOrganization = path.startsWith("api/organizations/");
      const updateFunction = this.subdomainFunction(
        "appointments",
        id,
        "update-patient",
        `Updates a patient's record in ${isOrganization ? "an organization" : "a clinic"}.`,
        { TABLE_NAME: database.table.tableName },
      );
      this.addPrivateRoute(
        apiGateway,
        database.table,
        path,
        "PATCH",
        updateFunction,
        {
          member: true,
          resourceType: isOrganization ? "ORGANIZATION" : "CLINIC",
        },
        PATIENT_EDIT_ACCESS,
      );
      if (isOrganization) {
        grantIndexQuery(updateFunction, database.table, ORGANIZATION_INDEX, [
          "ORG#*",
        ]);
      }
      grantIndexQuery(updateFunction, database.table, PATIENT_INDEX, [
        "PATIENT#*",
      ]);
    }

    // Sólo quien atiende en la sede (membership directa DOCTOR); eso lo
    // decide el caso de uso, porque la policy cuenta también el rol heredado.
    const schedulePolicy: RoutePolicy = {
      onboardingCompleted: false,
      member: true,
      resourceType: "CLINIC",
    };
    const saveScheduleFunction = this.subdomainFunction(
      "doctors",
      "SaveScheduleFunction",
      "save-schedule",
      "Saves the signed-in doctor's weekly schedule in a clinic.",
      { TABLE_NAME: database.table.tableName },
    );
    this.addPrivateRoute(
      apiGateway,
      database.table,
      "api/clinics/{resourceId}/doctors/me/schedule",
      "PUT",
      saveScheduleFunction,
      schedulePolicy,
      SAVE_SCHEDULE_ACCESS,
    );
    const getScheduleFunction = this.subdomainFunction(
      "doctors",
      "GetScheduleFunction",
      "get-schedule",
      "Returns the signed-in doctor's weekly schedule in a clinic.",
      { TABLE_NAME: database.table.tableName },
    );
    this.addPrivateRoute(
      apiGateway,
      database.table,
      "api/clinics/{resourceId}/doctors/me/schedule",
      "GET",
      getScheduleFunction,
      schedulePolicy,
      GET_SCHEDULE_ACCESS,
    );

    // Las especialidades, de la lista fija de WizyDoc
    // (docs/spec/doctor-specialties). La lista no exige el onboarding: la usa
    // «Tu consultorio».
    const listSpecialtiesFunction = this.subdomainFunction(
      "organizations",
      "ListSpecialtiesFunction",
      "list-specialties",
      "Returns WizyDoc's fixed list of medical specialties.",
      { TABLE_NAME: database.table.tableName },
    );
    this.addPrivateRoute(
      apiGateway,
      database.table,
      "api/specialties",
      "GET",
      listSpecialtiesFunction,
      { onboardingCompleted: false },
      {},
    );
    const getMySpecialtiesFunction = this.subdomainFunction(
      "organizations",
      "GetMySpecialtiesFunction",
      "get-my-specialties",
      "Returns the signed-in doctor's specialties in a clinic.",
      { TABLE_NAME: database.table.tableName },
    );
    this.addPrivateRoute(
      apiGateway,
      database.table,
      "api/clinics/{resourceId}/doctors/me/specialties",
      "GET",
      getMySpecialtiesFunction,
      { member: true, resourceType: "CLINIC" },
      GET_MY_SPECIALTIES_ACCESS,
    );
    const updateMySpecialtiesFunction = this.subdomainFunction(
      "organizations",
      "UpdateMySpecialtiesFunction",
      "update-my-specialties",
      "Replaces the signed-in doctor's specialties in a clinic.",
      { TABLE_NAME: database.table.tableName },
    );
    this.addPrivateRoute(
      apiGateway,
      database.table,
      "api/clinics/{resourceId}/doctors/me/specialties",
      "PUT",
      updateMySpecialtiesFunction,
      { member: true, resourceType: "CLINIC" },
      UPDATE_MY_SPECIALTIES_ACCESS,
    );

    // Sólo el administrador de la sede o de su organización
    // (docs/spec/clinic-booking-usage).
    const getBookingUsageFunction = this.subdomainFunction(
      "appointments",
      "GetBookingUsageFunction",
      "get-booking-usage",
      "Returns the account's monthly bookings and missed bookings for a clinic home.",
      { TABLE_NAME: database.table.tableName },
    );
    this.addPrivateRoute(
      apiGateway,
      database.table,
      "api/clinics/{resourceId}/booking-usage",
      "GET",
      getBookingUsageFunction,
      { member: true, resourceType: "CLINIC", roles: ["ADMIN"] },
      BOOKING_USAGE_ACCESS,
    );

    // El «WhatsApp o teléfono para pacientes»: sólo el administrador de la
    // sede o de su organización (docs/spec/clinic-patient-contact).
    const updateClinicPhoneFunction = this.subdomainFunction(
      "organizations",
      "UpdateClinicPhoneFunction",
      "update-clinic-phone",
      "Saves or removes the phone a clinic shows its patients.",
      { TABLE_NAME: database.table.tableName },
    );
    this.addPrivateRoute(
      apiGateway,
      database.table,
      "api/clinics/{resourceId}/patient-contact",
      "PUT",
      updateClinicPhoneFunction,
      { member: true, resourceType: "CLINIC", roles: ["ADMIN"] },
      UPDATE_CLINIC_PHONE_ACCESS,
    );

    // Inicio de la sede, para cualquier miembro: las citas de hoy y las
    // métricas (docs/spec/clinic-today).
    const getTodayAppointmentsFunction = this.subdomainFunction(
      "appointments",
      "GetTodayAppointmentsFunction",
      "get-today-appointments",
      "Returns today's appointments of a clinic, only the doctor's own for a DOCTOR.",
      { TABLE_NAME: database.table.tableName },
    );
    this.addPrivateRoute(
      apiGateway,
      database.table,
      "api/clinics/{resourceId}/appointments/today",
      "GET",
      getTodayAppointmentsFunction,
      { member: true, resourceType: "CLINIC" },
      TODAY_APPOINTMENTS_ACCESS,
    );
    const getClinicMetricsFunction = this.subdomainFunction(
      "appointments",
      "GetClinicMetricsFunction",
      "get-clinic-metrics",
      "Returns a clinic's metrics for the plans that include them.",
      { TABLE_NAME: database.table.tableName },
    );
    this.addPrivateRoute(
      apiGateway,
      database.table,
      "api/clinics/{resourceId}/metrics",
      "GET",
      getClinicMetricsFunction,
      { member: true, resourceType: "CLINIC" },
      CLINIC_METRICS_ACCESS,
    );
    for (const clinicHomeFunction of [
      getTodayAppointmentsFunction,
      getClinicMetricsFunction,
    ]) {
      grantIndexQuery(clinicHomeFunction, database.table, ORGANIZATION_INDEX, [
        "CLINIC#*",
      ]);
    }

    apiGateway.api.root
      .addResource("health")
      .addMethod("GET", new apigateway.LambdaIntegration(healthFunction));
  }

  private addPrivateRoute(
    apiGateway: ApiGateway,
    table: ITableV2,
    path: string,
    httpMethod: string,
    routeFunction: NodejsFunction,
    policy: RoutePolicy,
    routeAccess: TableAccess = {},
  ) {
    grantTableAccess(
      routeFunction,
      table,
      mergeTableAccess(
        SESSION_ACCESS,
        policy.resourceType === "CLINIC" ? CLINIC_ROUTE_ACCESS : {},
        routeAccess,
      ),
    );
    grantIndexQuery(routeFunction, table, USER_COGNITO_SUB_INDEX);
    apiGateway.addPrivateRoute(path, httpMethod, routeFunction, policy);
  }

  private subdomainFunction(
    subdomain: string,
    id: string,
    handlerName: string,
    description: string,
    environment: Record<string, string>,
  ): NodejsFunction {
    return new NodejsFunction(this, id, {
      description,
      entry: path.join(
        SUBDOMAINS_DIRECTORY,
        subdomain,
        "handlers",
        `${handlerName}.handler.ts`,
      ),
      runtime: lambda.Runtime.NODEJS_22_X,
      architecture: lambda.Architecture.ARM_64,
      timeout: FUNCTION_TIMEOUT,
      memorySize: FUNCTION_MEMORY_MB,
      environment: {
        ...environment,
        NODE_OPTIONS: "--enable-source-maps",
      },
      logGroup: new logs.LogGroup(this, `${id}Logs`, {
        retention: logs.RetentionDays.ONE_MONTH,
      }),
      bundling: { minify: true, sourceMap: true },
    });
  }
}

const mergeTableAccess = (...accesses: TableAccess[]): TableAccess => {
  const merged: TableAccess = {};
  for (const access of accesses) {
    for (const [action, keyPrefixes] of Object.entries(access) as [
      keyof TableAccess,
      string[],
    ][]) {
      merged[action] = [...(merged[action] ?? []), ...keyPrefixes];
    }
  }
  return merged;
};

const grantTableAccess = (
  routeFunction: NodejsFunction,
  table: ITableV2,
  access: TableAccess,
) => {
  for (const [action, keyPrefixes] of Object.entries(access)) {
    routeFunction.addToRolePolicy(
      new iam.PolicyStatement({
        actions: [action],
        resources: [table.tableArn],
        conditions: {
          "ForAllValues:StringLike": { "dynamodb:LeadingKeys": keyPrefixes },
        },
      }),
    );
  }
};

// `partitions` acota la consulta a esas particiones del índice: GSI1 guarda
// juntas cosas de muchos dueños (fichas, usuarios por correo, sedes).
const grantIndexQuery = (
  routeFunction: NodejsFunction,
  table: ITableV2,
  indexName: string,
  partitions?: string[],
) =>
  routeFunction.addToRolePolicy(
    new iam.PolicyStatement({
      actions: ["dynamodb:Query"],
      resources: [`${table.tableArn}/index/${indexName}`],
      ...(partitions
        ? {
            conditions: {
              "ForAllValues:StringLike": { "dynamodb:LeadingKeys": partitions },
            },
          }
        : {}),
    }),
  );
