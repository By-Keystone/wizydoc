import assert from "node:assert/strict";
import { test } from "node:test";
import { App } from "aws-cdk-lib";
import { Match, Template } from "aws-cdk-lib/assertions";
import {
  BackendStack,
  type BackendStackProps,
} from "../../infra/backend-stack";
import { routePolicySchema } from "../../src/authorization/application/authorize-request.usecase";

const SKIP_BUNDLING = { "aws:cdk:bundling-stacks": [] };

function synthesizeBackend(overrides: Partial<BackendStackProps> = {}) {
  const stack = new BackendStack(
    new App({ context: SKIP_BUNDLING }),
    "BackendTest",
    {
      env: { account: "111111111111", region: "us-east-2" },
      hostedZoneId: "Z0000000000000000000",
      zoneName: "wizydoc.app",
      apiDomainName: "api.wizydoc.app",
      frontendUrl: "https://app.wizydoc.app",
      emailFrom: "WizyDoc <no-reply@wizydoc.app>",
      termsAcceptanceRequired: false,
      ...overrides,
    },
  );

  return Template.fromStack(stack);
}

const functionLogicalId = (template: Template, functionName: string) => {
  const logicalId = Object.keys(
    template.findResources("AWS::Lambda::Function"),
  ).find((id) => id.startsWith(functionName));
  assert.ok(logicalId, `no se encontró la Lambda ${functionName}`);
  return logicalId;
};

const functionProperties = (template: Template, functionName: string) =>
  template.findResources("AWS::Lambda::Function")[
    functionLogicalId(template, functionName)
  ].Properties;

const policyFor = (template: Template, functionName: string) => {
  const role = functionProperties(template, functionName).Role["Fn::GetAtt"][0];
  const [policy] = Object.values(
    template.findResources("AWS::IAM::Policy"),
  ).filter((candidate) =>
    JSON.stringify(candidate.Properties.Roles).includes(role),
  );
  assert.ok(policy, `no se encontró la política de ${functionName}`);
  return JSON.stringify(policy.Properties.PolicyDocument);
};

const resourcePath = (template: Template, logicalId: string): string => {
  const { PathPart, ParentId } = template.findResources(
    "AWS::ApiGateway::Resource",
  )[logicalId].Properties;
  return ParentId.Ref
    ? `${resourcePath(template, ParentId.Ref)}/${PathPart}`
    : `/${PathPart}`;
};

const routePaths = (template: Template) =>
  Object.values(
    template.findResources("AWS::ApiGateway::Method", {
      Properties: { HttpMethod: "POST" },
    }),
  )
    .map(({ Properties }) => resourcePath(template, Properties.ResourceId.Ref))
    .sort();

test("las rutas POST son las del registro y la sesión, crear una organización (en el onboarding y vacía), terminar el onboarding, reservar desde el portal, registrar una reserva perdida, ver, cancelar y reprogramar la cita del link y ver sus horarios, buscar pacientes, buscar a una persona por su correo, invitar a una sede o a la organización, cambiar la contraseña y recuperarla, y exigen la clave de platform", () => {
  const template = synthesizeBackend();

  const postMethods = Object.values(
    template.findResources("AWS::ApiGateway::Method", {
      Properties: { HttpMethod: "POST" },
    }),
  );

  assert.deepEqual(routePaths(template), [
    "/api/accounts/me/organizations",
    "/api/auth/password-reset",
    "/api/auth/password-reset/confirm",
    "/api/auth/sign-in",
    "/api/auth/sign-out",
    "/api/auth/sign-up/code",
    "/api/auth/sign-up/code/verify",
    "/api/auth/sign-up/confirm",
    "/api/auth/token/refresh",
    "/api/booking/appointments",
    "/api/booking/clinics/{clinicId}/missed-bookings",
    "/api/booking/manage",
    "/api/booking/manage/cancel",
    "/api/booking/manage/has-slots",
    "/api/booking/manage/reschedule",
    "/api/booking/manage/slots",
    "/api/clinics/{resourceId}/invitations",
    "/api/clinics/{resourceId}/patients/search",
    "/api/organizations",
    "/api/organizations/{resourceId}/invitations",
    "/api/organizations/{resourceId}/patients/search",
    "/api/organizations/{resourceId}/users/lookup",
    "/api/users/me/onboarding/complete",
    "/api/users/me/password",
  ]);
  const lambdaByPath: Record<string, string> = {
    "/api/auth/password-reset": "RequestPasswordResetFunction",
    "/api/auth/password-reset/confirm": "ResetPasswordFunction",
    "/api/auth/sign-in": "SignInFunction",
    "/api/auth/sign-out": "SignOutFunction",
    "/api/auth/sign-up/code": "RequestSignUpCodeFunction",
    "/api/auth/sign-up/code/verify": "VerifySignUpCodeFunction",
    "/api/auth/sign-up/confirm": "ConfirmSignUpFunction",
    "/api/auth/token/refresh": "RefreshSessionFunction",
    "/api/booking/appointments": "ReserveAppointmentFunction",
    "/api/booking/clinics/{clinicId}/missed-bookings":
      "RecordMissedBookingFunction",
    "/api/booking/manage": "GetManagedAppointmentFunction",
    "/api/booking/manage/cancel": "CancelManagedAppointmentFunction",
    "/api/booking/manage/has-slots": "HasRescheduleSlotsFunction",
    "/api/booking/manage/reschedule": "RescheduleManagedAppointmentFunction",
    "/api/booking/manage/slots": "GetRescheduleSlotsFunction",
    "/api/clinics/{resourceId}/patients/search": "SearchClinicPatientsFunction",
    "/api/clinics/{resourceId}/invitations": "InviteClinicUserFunction",
    "/api/organizations/{resourceId}/patients/search":
      "SearchOrganizationPatientsFunction",
    "/api/organizations/{resourceId}/users/lookup":
      "LookupOrganizationUserFunction",
    "/api/organizations/{resourceId}/invitations":
      "InviteOrganizationUserFunction",
    "/api/accounts/me/organizations": "CreateAccountOrganizationFunction",
    "/api/organizations": "CreateOrganizationFunction",
    "/api/users/me/onboarding/complete": "CompleteOnboardingFunction",
    "/api/users/me/password": "ChangePasswordFunction",
  };
  for (const { Properties } of postMethods) {
    const functionName =
      lambdaByPath[resourcePath(template, Properties.ResourceId.Ref)];
    assert.ok(
      JSON.stringify(Properties.Integration.Uri).includes(
        functionLogicalId(template, functionName),
      ),
      functionName,
    );
  }
  for (const method of postMethods) {
    assert.equal(method.Properties.ApiKeyRequired, true);
  }
});

test("las rutas GET son /health, /api/me, /api/organizations, su resumen, las memberships, el horario y las especialidades del médico, la lista de especialidades, el uso del mes de la sede, los pacientes, los usuarios y el portal de reservas, exigen la clave de platform y no hay ruta comodín", () => {
  const template = synthesizeBackend();

  const getMethods = Object.values(
    template.findResources("AWS::ApiGateway::Method", {
      Properties: { HttpMethod: "GET" },
    }),
  );
  const pathParts = Object.values(
    template.findResources("AWS::ApiGateway::Resource"),
  ).map((resource) => resource.Properties.PathPart);
  const httpMethods = Object.values(
    template.findResources("AWS::ApiGateway::Method"),
  ).map((method) => method.Properties.HttpMethod);

  assert.deepEqual(
    getMethods
      .map(({ Properties }) =>
        resourcePath(template, Properties.ResourceId.Ref),
      )
      .sort(),
    [
      "/api/booking/clinics/{clinicId}",
      "/api/booking/clinics/{clinicId}/doctors/{doctorUserId}/slots",
      "/api/booking/clinics/{clinicId}/status",
      "/api/clinics/{resourceId}/appointments/today",
      "/api/clinics/{resourceId}/booking-usage",
      "/api/clinics/{resourceId}/doctors/me/schedule",
      "/api/clinics/{resourceId}/doctors/me/specialties",
      "/api/clinics/{resourceId}/metrics",
      "/api/clinics/{resourceId}/patients",
      "/api/clinics/{resourceId}/patients/{patientId}",
      "/api/clinics/{resourceId}/users",
      "/api/me",
      "/api/organizations",
      "/api/organizations/{resourceId}/patients",
      "/api/organizations/{resourceId}/patients/{patientId}",
      "/api/organizations/{resourceId}/summary",
      "/api/organizations/{resourceId}/users",
      "/api/specialties",
      "/api/users/me/memberships",
      "/health",
    ],
  );
  for (const method of getMethods) {
    assert.equal(method.Properties.ApiKeyRequired, true);
  }
  assert.ok(pathParts.includes("health"));
  assert.equal(pathParts.includes("{proxy+}"), false);
  assert.equal(httpMethods.includes("ANY"), false);
});

// La consulta al índice se lista aparte (`dynamodb:Query (índice)`): una
// Lambda puede consultar la tabla y el índice con particiones distintas.
const accessByAction = (template: Template, functionName: string) => {
  const statements: {
    Action: string | string[];
    Resource: unknown;
    Condition?: Record<string, Record<string, string[]>>;
  }[] = JSON.parse(policyFor(template, functionName)).Statement;
  const entries = statements
    .filter(({ Condition }) => Condition?.["ForAllValues:StringLike"])
    .map(({ Action, Resource, Condition }) => [
      JSON.stringify(Resource).includes("/index/GSI2")
        ? `${Action} (índice GSI2)`
        : JSON.stringify(Resource).includes("/index/")
          ? `${Action} (índice)`
          : String(Action),
      Condition?.["ForAllValues:StringLike"]["dynamodb:LeadingKeys"],
    ]);
  // Dos sentencias con la misma clave se pisarían sin avisar.
  const keys = entries.map(([key]) => key);
  assert.equal(new Set(keys).size, keys.length, `${functionName}: ${keys}`);
  return Object.fromEntries(entries);
};

test("cada Lambda sólo tiene los permisos que usa", () => {
  const template = synthesizeBackend();

  assert.deepEqual(accessByAction(template, "RequestSignUpCodeFunction"), {
    "dynamodb:PutItem": ["SIGN_UP_CODE#*", "SIGN_UP_NOTICE#*"],
    "dynamodb:UpdateItem": ["EMAIL_SEND_ATTEMPTS#*"],
  });
  assert.deepEqual(accessByAction(template, "ConfirmSignUpFunction"), {
    "dynamodb:GetItem": ["SIGN_UP_VERIFICATION#*"],
    "dynamodb:PutItem": ["USER#*", "ACCOUNT#*"],
    "dynamodb:DeleteItem": ["SIGN_UP_VERIFICATION#*"],
  });
  assert.deepEqual(accessByAction(template, "VerifySignUpCodeFunction"), {
    "dynamodb:PutItem": ["SIGN_UP_VERIFICATION#*"],
    "dynamodb:UpdateItem": ["SIGN_UP_CODE#*", "SIGN_UP_VERIFY_ATTEMPTS#*"],
    "dynamodb:DeleteItem": ["SIGN_UP_CODE#*"],
  });
  assert.deepEqual(accessByAction(template, "SignInFunction"), {
    "dynamodb:UpdateItem": ["SIGN_IN_ATTEMPTS#*"],
  });
  assert.deepEqual(accessByAction(template, "MeFunction"), {
    "dynamodb:Query": ["USER#*", "ACCOUNT#*"],
    "dynamodb:GetItem": ["USER#*"],
  });
  for (const [functionName, action] of [
    ["SaveScheduleFunction", "dynamodb:PutItem"],
    ["GetScheduleFunction", "dynamodb:GetItem"],
  ] as const) {
    assert.deepEqual(accessByAction(template, functionName), {
      "dynamodb:Query": ["USER#*"],
      "dynamodb:GetItem": [
        "CLINIC#*",
        ...(action === "dynamodb:GetItem" ? ["USER#*"] : []),
      ],
      ...(action === "dynamodb:PutItem"
        ? { "dynamodb:PutItem": ["USER#*"] }
        : {}),
    });
  }
  // Las especialidades del médico: su membership, más la policy de sede; la
  // lista no lee la tabla más allá de la sesión (docs/spec/doctor-specialties).
  assert.deepEqual(accessByAction(template, "GetMySpecialtiesFunction"), {
    "dynamodb:Query": ["USER#*"],
    "dynamodb:GetItem": ["CLINIC#*", "USER#*"],
  });
  // El número de la sede para sus pacientes: sólo el ítem de la sede
  // (docs/spec/clinic-patient-contact).
  assert.deepEqual(accessByAction(template, "UpdateClinicPhoneFunction"), {
    "dynamodb:Query": ["USER#*"],
    "dynamodb:GetItem": ["CLINIC#*"],
    "dynamodb:UpdateItem": ["CLINIC#*"],
  });
  assert.deepEqual(accessByAction(template, "UpdateMySpecialtiesFunction"), {
    "dynamodb:Query": ["USER#*"],
    "dynamodb:GetItem": ["CLINIC#*"],
    "dynamodb:UpdateItem": ["USER#*"],
  });
  assert.deepEqual(accessByAction(template, "ListSpecialtiesFunction"), {
    "dynamodb:Query": ["USER#*"],
  });
  // El uso del mes de la sede: la policy (sesión y sede) más el plan, las
  // reservas del mes y las reservas perdidas de la cuenta.
  assert.deepEqual(accessByAction(template, "GetBookingUsageFunction"), {
    "dynamodb:Query": ["USER#*", "MISSED_BOOKINGS#*"],
    "dynamodb:GetItem": ["CLINIC#*", "ACCOUNT#*", "BOOKINGS#*"],
  });
  // Inicio de la sede (docs/spec/clinic-today): la policy de sede, más el
  // paciente y el médico de cada cita, o el plan; del índice, sólo la sede.
  assert.deepEqual(accessByAction(template, "GetTodayAppointmentsFunction"), {
    "dynamodb:Query": ["USER#*"],
    "dynamodb:GetItem": ["CLINIC#*", "PATIENT#*", "USER#*"],
    "dynamodb:Query (índice)": ["CLINIC#*"],
  });
  assert.deepEqual(accessByAction(template, "GetClinicMetricsFunction"), {
    "dynamodb:Query": ["USER#*"],
    "dynamodb:GetItem": ["CLINIC#*", "ACCOUNT#*"],
    "dynamodb:Query (índice)": ["CLINIC#*"],
  });
  assert.deepEqual(accessByAction(template, "ListOrganizationsFunction"), {
    "dynamodb:Query": ["USER#*"],
    "dynamodb:GetItem": ["ORG#*"],
  });
  assert.ok(
    policyFor(template, "ListOrganizationsFunction").includes("/index/GSI1"),
  );
  assert.deepEqual(accessByAction(template, "CreateOrganizationFunction"), {
    "dynamodb:Query": ["USER#*"],
    "dynamodb:GetItem": ["ACCOUNT#*", "IDEMPOTENCY#*"],
    "dynamodb:PutItem": [
      "ORG#*",
      "CLINIC#*",
      "USER#*",
      "ORG_NAME#*",
      "IDEMPOTENCY#*",
    ],
  });
  assert.deepEqual(
    accessByAction(template, "CreateAccountOrganizationFunction"),
    {
      "dynamodb:Query": ["USER#*"],
      "dynamodb:GetItem": ["ACCOUNT#*"],
      "dynamodb:PutItem": ["ORG#*", "USER#*", "ORG_NAME#*"],
    },
  );
  assert.ok(
    policyFor(template, "CreateAccountOrganizationFunction").includes(
      "/index/GSI1",
    ),
  );
  assert.deepEqual(accessByAction(template, "ListMembershipsFunction"), {
    "dynamodb:Query": ["USER#*"],
    "dynamodb:GetItem": ["ORG#*", "CLINIC#*"],
  });
  assert.ok(
    policyFor(template, "ListMembershipsFunction").includes("/index/GSI1"),
  );
  // El resumen sólo lee la sesión y el índice: nada de la tabla base.
  assert.deepEqual(accessByAction(template, "GetOrganizationSummaryFunction"), {
    "dynamodb:Query": ["USER#*"],
  });
  assert.ok(
    policyFor(template, "GetOrganizationSummaryFunction").includes(
      "/index/GSI1",
    ),
  );
  assert.deepEqual(accessByAction(template, "SetSubscriptionFunction"), {
    "dynamodb:Query": ["USER#*"],
    "dynamodb:GetItem": ["ACCOUNT#*"],
    "dynamodb:PutItem": ["ACCOUNT#*"],
  });
  assert.deepEqual(accessByAction(template, "CompleteOnboardingFunction"), {
    "dynamodb:Query": ["USER#*", "ACCOUNT#*"],
    "dynamodb:GetItem": ["USER#*"],
    "dynamodb:UpdateItem": ["USER#*"],
  });
  assert.deepEqual(accessByAction(template, "UpdateProfileFunction"), {
    "dynamodb:Query": ["USER#*"],
    "dynamodb:UpdateItem": ["USER#*"],
  });
  const meStatements = policyFor(template, "MeFunction");
  for (const forbidden of [
    "PutItem",
    "UpdateItem",
    "DeleteItem",
    "CLINIC#*",
    "/index/GSI1",
    "/index/*",
    "cognito-idp:",
    "ses:",
  ]) {
    assert.equal(meStatements.includes(forbidden), false, forbidden);
  }
  assert.deepEqual(accessByAction(template, "RefreshSessionFunction"), {});
  assert.deepEqual(accessByAction(template, "SignOutFunction"), {});
});

test("la confirmación crea y borra usuarios en Cognito, inicia la sesión, consulta sólo el índice por correo y no envía correos", () => {
  const template = synthesizeBackend();
  const policy = policyFor(template, "ConfirmSignUpFunction");

  const cognitoActions = JSON.parse(policy)
    .Statement.flatMap(({ Action }: { Action: string | string[] }) => Action)
    .filter((action: string) => action.startsWith("cognito-idp:"))
    .sort();
  assert.deepEqual(cognitoActions, [
    "cognito-idp:AdminCreateUser",
    "cognito-idp:AdminDeleteUser",
    "cognito-idp:AdminInitiateAuth",
    "cognito-idp:AdminSetUserPassword",
    "cognito-idp:DescribeUserPoolClient",
  ]);
  for (const expected of ["dynamodb:Query", "/index/GSI1"]) {
    assert.ok(policy.includes(expected), expected);
  }
  for (const forbidden of [
    "ses:",
    "/index/*",
    "EMAIL_SEND_ATTEMPTS#*",
    "SIGN_UP_CODE#*",
  ]) {
    assert.equal(policy.includes(forbidden), false, forbidden);
  }
  assert.deepEqual(
    Object.keys(
      functionProperties(template, "ConfirmSignUpFunction").Environment
        .Variables,
    ).sort(),
    [
      "NODE_OPTIONS",
      "PLATFORM_CLIENT_ID",
      "TABLE_NAME",
      "TERMS_ACCEPTANCE_REQUIRED",
      "USER_POOL_ID",
    ],
  );
});

test("sólo la confirmación y el inicio de sesión inician sesiones, y sólo las cuatro Lambdas de la sesión leen el secreto del cliente", () => {
  const template = synthesizeBackend();

  for (const functionName of [
    "RequestSignUpCodeFunction",
    "VerifySignUpCodeFunction",
  ]) {
    const policy = policyFor(template, functionName);
    assert.equal(policy.includes("AdminInitiateAuth"), false, functionName);
    assert.equal(
      policy.includes("DescribeUserPoolClient"),
      false,
      functionName,
    );
  }
});

test("cambiar la contraseña sólo comprueba y guarda la contraseña en Cognito, cierra las sesiones y no toca la tabla más allá de la policy", () => {
  const template = synthesizeBackend();
  const policy = policyFor(template, "ChangePasswordFunction");

  const cognitoActions = JSON.parse(policy)
    .Statement.flatMap(({ Action }: { Action: string | string[] }) => Action)
    .filter((action: string) => action.startsWith("cognito-idp:"))
    .sort();
  assert.deepEqual(cognitoActions, [
    "cognito-idp:AdminInitiateAuth",
    "cognito-idp:AdminSetUserPassword",
    "cognito-idp:AdminUserGlobalSignOut",
    "cognito-idp:DescribeUserPoolClient",
  ]);
  for (const forbidden of [
    "ses:",
    "AdminCreateUser",
    "AdminDeleteUser",
    "dynamodb:PutItem",
    "dynamodb:UpdateItem",
    "dynamodb:DeleteItem",
  ]) {
    assert.equal(policy.includes(forbidden), false, forbidden);
  }
  assert.deepEqual(
    Object.keys(
      functionProperties(template, "ChangePasswordFunction").Environment
        .Variables,
    ).sort(),
    [
      "NODE_OPTIONS",
      "PLATFORM_CLIENT_ID",
      "ROUTE_POLICY",
      "TABLE_NAME",
      "USER_POOL_ID",
    ],
  );
});

test("renovar y cerrar la sesión sólo leen el secreto del cliente, sin tabla, correos ni más permisos de Cognito", () => {
  const template = synthesizeBackend();

  for (const functionName of ["RefreshSessionFunction", "SignOutFunction"]) {
    const statements: { Action: string | string[] }[] = JSON.parse(
      policyFor(template, functionName),
    ).Statement;
    assert.deepEqual(
      statements.flatMap(({ Action }) => Action),
      ["cognito-idp:DescribeUserPoolClient"],
      functionName,
    );
    assert.deepEqual(
      Object.keys(
        functionProperties(template, functionName).Environment.Variables,
      ).sort(),
      ["NODE_OPTIONS", "PLATFORM_CLIENT_ID", "USER_POOL_ID"],
      functionName,
    );
  }
});

test("el inicio de sesión sólo inicia sesiones, lee el secreto del cliente, cuenta intentos y consulta el índice por sub", () => {
  const template = synthesizeBackend();
  const policy = policyFor(template, "SignInFunction");

  const cognitoActions = JSON.parse(policy)
    .Statement.flatMap(({ Action }: { Action: string | string[] }) => Action)
    .filter((action: string) => action.startsWith("cognito-idp:"))
    .sort();
  assert.deepEqual(cognitoActions, [
    "cognito-idp:AdminInitiateAuth",
    "cognito-idp:DescribeUserPoolClient",
  ]);
  for (const expected of ["dynamodb:Query", "/index/GSI2"]) {
    assert.ok(policy.includes(expected), expected);
  }
  for (const forbidden of [
    "ses:",
    "/index/GSI1",
    "/index/*",
    "dynamodb:GetItem",
    "dynamodb:PutItem",
    "dynamodb:DeleteItem",
    "USER#*",
  ]) {
    assert.equal(policy.includes(forbidden), false, forbidden);
  }
  assert.deepEqual(
    Object.keys(
      functionProperties(template, "SignInFunction").Environment.Variables,
    ).sort(),
    ["NODE_OPTIONS", "PLATFORM_CLIENT_ID", "TABLE_NAME", "USER_POOL_ID"],
  );
});

test("el inicio de sesión no cambia lo que consultan las Lambdas del registro", () => {
  const template = synthesizeBackend();

  for (const functionName of [
    "RequestSignUpCodeFunction",
    "ConfirmSignUpFunction",
  ]) {
    const policy = policyFor(template, functionName);
    assert.ok(policy.includes("/index/GSI1"), functionName);
    assert.equal(policy.includes("/index/GSI2"), false, functionName);
  }
});

test("la verificación del código no envía correos, no toca Cognito ni usuarios y no consulta índices", () => {
  const policy = policyFor(synthesizeBackend(), "VerifySignUpCodeFunction");

  for (const forbidden of [
    "ses:",
    "cognito-idp",
    "dynamodb:Query",
    "/index/",
    "USER#*",
    "EMAIL_SEND_ATTEMPTS#*",
  ]) {
    assert.equal(policy.includes(forbidden), false, forbidden);
  }
});

test("la Lambda de la verificación sólo recibe el nombre de la tabla", () => {
  const { Environment } = functionProperties(
    synthesizeBackend(),
    "VerifySignUpCodeFunction",
  );

  assert.deepEqual(Object.keys(Environment.Variables).sort(), [
    "NODE_OPTIONS",
    "TABLE_NAME",
  ]);
});

test("el pedido del código escribe sólo sus prefijos, consulta sólo el índice por correo, envía con sus dos plantillas y no toca Cognito", () => {
  const policy = policyFor(synthesizeBackend(), "RequestSignUpCodeFunction");

  for (const expected of [
    "dynamodb:PutItem",
    "dynamodb:LeadingKeys",
    "SIGN_UP_CODE#*",
    "SIGN_UP_NOTICE#*",
    "EMAIL_SEND_ATTEMPTS#*",
    "dynamodb:Query",
    "/index/GSI1",
    "ses:SendTemplatedEmail",
    ":identity/*",
    ":template/BackendTest-sign-up-code",
    ":template/BackendTest-account-exists",
  ]) {
    assert.ok(policy.includes(expected), expected);
  }
  for (const forbidden of ["cognito-idp", "USER#*", "/index/*"]) {
    assert.equal(policy.includes(forbidden), false, forbidden);
  }
});

test("la Lambda del pedido del código recibe los nombres de sus dos plantillas y se crea después de ellas, y el stack tiene las plantillas de todos los correos", () => {
  const template = synthesizeBackend();
  const sesTemplates = template.findResources("AWS::SES::Template");

  assert.deepEqual(
    Object.values(sesTemplates)
      .map((resource) => resource.Properties.Template.TemplateName)
      .sort(),
    [
      "BackendTest-account-exists",
      "BackendTest-appointment-cancelled-doctor",
      "BackendTest-appointment-cancelled-patient",
      "BackendTest-appointment-confirmed",
      "BackendTest-appointment-rescheduled-doctor",
      "BackendTest-appointment-rescheduled-patient",
      "BackendTest-monthly-cap-reached",
      "BackendTest-monthly-cap-warning",
      "BackendTest-password-reset",
      "BackendTest-sign-up-code",
      "BackendTest-user-invitation",
    ],
  );
  const { Variables } = functionProperties(
    template,
    "RequestSignUpCodeFunction",
  ).Environment;
  assert.equal(Variables.ACCOUNT_EXISTS_TEMPLATE, "BackendTest-account-exists");
  assert.equal(Variables.SIGN_UP_CODE_TEMPLATE, "BackendTest-sign-up-code");
  const { DependsOn } = template.findResources("AWS::Lambda::Function")[
    functionLogicalId(template, "RequestSignUpCodeFunction")
  ];
  for (const sesTemplateId of Object.keys(sesTemplates)) {
    assert.ok(DependsOn.includes(sesTemplateId));
  }
});

test("el pedido del código puede enviar sus dos plantillas", () => {
  const template = synthesizeBackend();
  const policy = policyFor(template, "RequestSignUpCodeFunction");

  assert.ok(policy.includes(":template/BackendTest-sign-up-code"));
  assert.ok(policy.includes(":template/BackendTest-account-exists"));
});

test("recuperar la contraseña sólo lee y escribe sus ítems, manda sólo su plantilla y sólo cambia la contraseña en Cognito", () => {
  const template = synthesizeBackend();

  // Del índice, sólo los correos: la ruta es pública y GSI1 también agrupa
  // sedes.
  assert.deepEqual(accessByAction(template, "RequestPasswordResetFunction"), {
    "dynamodb:PutItem": ["PASSWORD_RESET#*"],
    "dynamodb:UpdateItem": ["PASSWORD_RESET_SEND_ATTEMPTS#*"],
    "dynamodb:Query (índice)": ["USER_EMAIL#*"],
  });
  const requestPolicy = policyFor(template, "RequestPasswordResetFunction");
  assert.ok(requestPolicy.includes(":template/BackendTest-password-reset"));
  assert.equal(
    requestPolicy.includes(":template/BackendTest-sign-up-code"),
    false,
  );
  assert.equal(requestPolicy.includes("cognito-idp:"), false);
  assert.equal(
    functionProperties(template, "RequestPasswordResetFunction").Environment
      .Variables.PASSWORD_RESET_TEMPLATE,
    "BackendTest-password-reset",
  );

  assert.deepEqual(accessByAction(template, "ResetPasswordFunction"), {
    "dynamodb:GetItem": ["USER#*"],
    "dynamodb:DeleteItem": ["PASSWORD_RESET#*"],
    "dynamodb:UpdateItem": ["PASSWORD_RESET_ATTEMPTS#*"],
  });
  const resetPolicy = JSON.parse(policyFor(template, "ResetPasswordFunction"));
  const cognitoActions = resetPolicy.Statement.flatMap(
    ({ Action }: { Action: string | string[] }) => Action,
  )
    .filter((action: string) => action.startsWith("cognito-idp:"))
    .sort();
  assert.deepEqual(cognitoActions, [
    "cognito-idp:AdminSetUserPassword",
    "cognito-idp:AdminUserGlobalSignOut",
  ]);
  assert.equal(JSON.stringify(resetPolicy).includes("ses:"), false);
});

test("las Lambdas de los usuarios tienen 15 segundos, 512 MB y logs que se conservan un mes", () => {
  const template = synthesizeBackend();

  for (const functionName of [
    "RequestSignUpCodeFunction",
    "VerifySignUpCodeFunction",
    "ConfirmSignUpFunction",
    "SignInFunction",
    "RefreshSessionFunction",
    "SignOutFunction",
    "MeFunction",
    "UpdateProfileFunction",
    "SetSubscriptionFunction",
    "CreateOrganizationFunction",
    "ListOrganizationsFunction",
    "GetOrganizationSummaryFunction",
    "GetBookingClinicFunction",
    "GetDoctorSlotsFunction",
    "GetBookingStatusFunction",
    "RecordMissedBookingFunction",
    "SaveScheduleFunction",
    "GetScheduleFunction",
    "GetBookingUsageFunction",
    "GetTodayAppointmentsFunction",
    "GetClinicMetricsFunction",
    "GetMySpecialtiesFunction",
    "UpdateMySpecialtiesFunction",
    "UpdateClinicPhoneFunction",
    "ListSpecialtiesFunction",
    "CompleteOnboardingFunction",
    "ChangePasswordFunction",
  ]) {
    const properties = functionProperties(template, functionName);
    assert.equal(properties.Timeout, 15, functionName);
    assert.equal(properties.MemorySize, 512, functionName);
    assert.equal(
      properties.Environment.Variables.NODE_OPTIONS,
      "--enable-source-maps",
      functionName,
    );
  }
  assert.equal(
    Object.values(template.findResources("AWS::Logs::LogGroup")).filter(
      (logGroup) => logGroup.Properties.RetentionInDays === 30,
    ).length >= 6,
    true,
  );
});

test("el flag de los términos llega apagado a la Lambda de la confirmación salvo que se encienda", () => {
  const flagOf = (template: Template) =>
    functionProperties(template, "ConfirmSignUpFunction").Environment.Variables
      .TERMS_ACCEPTANCE_REQUIRED;

  assert.equal(
    flagOf(synthesizeBackend({ termsAcceptanceRequired: false })),
    "false",
  );
  assert.equal(
    flagOf(synthesizeBackend({ termsAcceptanceRequired: true })),
    "true",
  );
});

test("las Lambdas pueden enviar a cualquier identidad, como el destinatario en el sandbox, pero sólo desde la dirección de EMAIL_FROM", () => {
  const template = synthesizeBackend({
    emailFrom: "WizyDoc <no-reply@support.wizydoc.app>",
  });

  const sendEmailStatement = JSON.parse(
    policyFor(template, "RequestSignUpCodeFunction"),
  ).Statement.find(
    (statement: { Action: string | string[] }) =>
      JSON.stringify(statement.Action) === '"ses:SendTemplatedEmail"',
  );
  assert.ok(sendEmailStatement);
  assert.ok(
    JSON.stringify(sendEmailStatement.Resource).includes(":identity/*"),
  );
  assert.deepEqual(sendEmailStatement.Condition, {
    StringEquals: { "ses:FromAddress": "no-reply@support.wizydoc.app" },
  });
});

test("la tabla borra con TTL los ítems con DeleteAfter", () => {
  synthesizeBackend().hasResourceProperties("AWS::DynamoDB::GlobalTable", {
    TimeToLiveSpecification: { AttributeName: "DeleteAfter", Enabled: true },
    GlobalSecondaryIndexes: Match.arrayWith([
      Match.objectLike({ IndexName: "GSI1" }),
    ]),
  });
});

test("el stack tiene un solo user pool, con el cliente de platform, y la confirmación recibe su id", () => {
  const template = synthesizeBackend();
  const [poolLogicalId] = Object.keys(
    template.findResources("AWS::Cognito::UserPool"),
  );

  assert.equal(
    Object.keys(template.findResources("AWS::Cognito::UserPool")).length,
    1,
  );
  const clients = Object.values(
    template.findResources("AWS::Cognito::UserPoolClient"),
  );
  assert.equal(clients.length, 1);
  for (const client of clients) {
    assert.deepEqual(client.Properties.UserPoolId, { Ref: poolLogicalId });
  }
  assert.deepEqual(
    functionProperties(template, "ConfirmSignUpFunction").Environment.Variables
      .USER_POOL_ID,
    { Ref: poolLogicalId },
  );
});

const PUBLIC_ROUTES = [
  "POST /api/booking/appointments",
  "POST /api/booking/manage",
  "POST /api/booking/manage/cancel",
  "POST /api/booking/manage/has-slots",
  "POST /api/booking/manage/reschedule",
  "POST /api/booking/manage/slots",
  "POST /api/booking/clinics/{clinicId}/missed-bookings",
  "GET /api/booking/clinics/{clinicId}/status",
  "GET /api/booking/clinics/{clinicId}",
  "GET /api/booking/clinics/{clinicId}/doctors/{doctorUserId}/slots",
  "GET /health",
  "POST /api/auth/password-reset",
  "POST /api/auth/password-reset/confirm",
  "POST /api/auth/sign-in",
  "POST /api/auth/sign-out",
  "POST /api/auth/sign-up/code",
  "POST /api/auth/sign-up/code/verify",
  "POST /api/auth/sign-up/confirm",
  "POST /api/auth/token/refresh",
];

const functionOfMethod = (template: Template, integrationUri: unknown) => {
  const [logicalId] = Object.keys(
    template.findResources("AWS::Lambda::Function"),
  ).filter((id) => JSON.stringify(integrationUri).includes(id));
  assert.ok(logicalId, "el método no tiene una Lambda");
  return {
    logicalId,
    properties: template.findResources("AWS::Lambda::Function")[logicalId]
      .Properties,
  };
};

test("toda ruta privada declara su policy y exige la clave de platform y el ID token", () => {
  const template = synthesizeBackend();
  const methods = Object.values(
    template.findResources("AWS::ApiGateway::Method"),
  );
  const authorizers = Object.entries(
    template.findResources("AWS::ApiGateway::Authorizer"),
  );

  assert.equal(authorizers.length, 1);
  const [clientLogicalId] = Object.keys(
    template.findResources("AWS::Cognito::UserPoolClient"),
  );
  assert.deepEqual(authorizers[0][1].Properties.IdentityValidationExpression, {
    "Fn::Join": ["", ["^", { Ref: clientLogicalId }, "$"]],
  });
  const privateMethods = methods.filter(
    ({ Properties }) =>
      !PUBLIC_ROUTES.includes(
        `${Properties.HttpMethod} ${resourcePath(template, Properties.ResourceId.Ref)}`,
      ),
  );
  assert.ok(privateMethods.length > 0);
  for (const { Properties } of privateMethods) {
    assert.equal(Properties.AuthorizationType, "COGNITO_USER_POOLS");
    assert.deepEqual(Properties.AuthorizerId, { Ref: authorizers[0][0] });
    assert.equal(Properties.ApiKeyRequired, true);
    const { ROUTE_POLICY } = functionOfMethod(
      template,
      Properties.Integration.Uri,
    ).properties.Environment.Variables;
    assert.ok(routePolicySchema.safeParse(JSON.parse(ROUTE_POLICY)).success);
  }
  for (const { Properties } of methods) {
    assert.equal(Properties.ApiKeyRequired, true);
  }
});

// Leen sedes aunque la ruta no sea de una sede: las memberships, las sedes
// sueltas de quien es miembro sólo de ellas (docs/spec/workspace-selection);
// la ficha de la organización, las sedes de su historial; la lista de usuarios
// de la organización, el nombre de cada sede (docs/spec/user-invitations).
const READS_CLINICS_WITHOUT_ROUTE = [
  // El nombre de las sedes que deja o donde sigue un administrador al bajarlo.
  "InviteOrganizationUserFunction",
  "ListMembershipsFunction",
  "GetOrganizationPatientFunction",
  "ListOrganizationUsersFunction",
];

test("toda Lambda de una ruta privada puede leer al usuario de la sesión y sus memberships", () => {
  const template = synthesizeBackend();

  const privateMethods = Object.values(
    template.findResources("AWS::ApiGateway::Method"),
  ).filter(({ Properties }) => Properties.AuthorizerId);
  assert.ok(privateMethods.length > 0);
  for (const { Properties } of privateMethods) {
    const { logicalId, properties } = functionOfMethod(
      template,
      Properties.Integration.Uri,
    );

    assert.ok(
      accessByAction(template, logicalId)["dynamodb:Query"]?.includes("USER#*"),
      logicalId,
    );
    assert.ok(
      policyFor(template, logicalId).includes("/index/GSI2"),
      logicalId,
    );
    assert.ok(properties.Environment.Variables.TABLE_NAME, logicalId);
    const { resourceType } = JSON.parse(
      properties.Environment.Variables.ROUTE_POLICY,
    );
    const clinicReads = accessByAction(template, logicalId)["dynamodb:GetItem"];
    assert.equal(
      clinicReads?.includes("CLINIC#*") ?? false,
      resourceType === "CLINIC" ||
        READS_CLINICS_WITHOUT_ROUTE.some((name) => logicalId.startsWith(name)),
      logicalId,
    );
  }
});

const LAMBDA_DESCRIPTION_MAX_LENGTH = 256;

test("toda Lambda del stack dice en su descripción qué hace", () => {
  const functions = Object.entries(
    synthesizeBackend().findResources("AWS::Lambda::Function"),
  );

  assert.ok(functions.length > 0);
  for (const [logicalId, lambdaFunction] of functions) {
    const description: string | undefined =
      lambdaFunction.Properties.Description;
    assert.ok(description, `${logicalId} no tiene descripción`);
    assert.doesNotMatch(description, /\/api\/|\b(GET|POST)\b/, logicalId);
    assert.ok(
      description.length <= LAMBDA_DESCRIPTION_MAX_LENGTH,
      `la descripción de ${logicalId} pasa de ${LAMBDA_DESCRIPTION_MAX_LENGTH} caracteres`,
    );
  }
});

test("las rutas del portal de reservas son públicas, con clave de API, y sólo leen la sede, los usuarios y las particiones de sede del índice", () => {
  const template = synthesizeBackend();
  const methods = Object.values(
    template.findResources("AWS::ApiGateway::Method"),
  ).filter(({ Properties }) =>
    resourcePath(template, Properties.ResourceId.Ref).startsWith(
      "/api/booking/",
    ),
  );

  assert.equal(methods.length, 10);
  for (const { Properties } of methods) {
    assert.equal(Properties.AuthorizationType, "NONE");
    assert.equal(Properties.ApiKeyRequired, true);
  }
  for (const functionName of [
    "GetBookingClinicFunction",
    "GetDoctorSlotsFunction",
  ]) {
    // Del índice, sólo las particiones de las sedes.
    assert.deepEqual(accessByAction(template, functionName), {
      "dynamodb:GetItem": ["CLINIC#*", "USER#*"],
      "dynamodb:Query (índice)": ["CLINIC#*"],
    });
    const policy = policyFor(template, functionName);
    assert.ok(policy.includes("/index/GSI1"));
    assert.equal(
      functionProperties(template, functionName).Environment.Variables
        .ROUTE_POLICY,
      undefined,
    );
  }
});

test("ver la cita del link sólo lee la cita, el plan, la sede y el médico, sin la ficha ni escrituras", () => {
  const template = synthesizeBackend();

  assert.deepEqual(accessByAction(template, "GetManagedAppointmentFunction"), {
    "dynamodb:GetItem": ["APPOINTMENT#*", "ACCOUNT#*", "CLINIC#*", "USER#*"],
  });
});

test("los horarios para reprogramar sólo leen la cita, el plan, la sede, el médico y las citas de la sede en el índice", () => {
  const template = synthesizeBackend();

  for (const functionName of [
    "GetRescheduleSlotsFunction",
    "HasRescheduleSlotsFunction",
  ]) {
    assert.deepEqual(accessByAction(template, functionName), {
      "dynamodb:GetItem": ["APPOINTMENT#*", "ACCOUNT#*", "CLINIC#*", "USER#*"],
      "dynamodb:Query (índice)": ["CLINIC#*"],
    });
  }
});

test("reprogramar desde el link lee lo de los horarios, mueve la cita, libera su horario, toma el nuevo y manda sus dos correos", () => {
  const template = synthesizeBackend();

  assert.deepEqual(
    accessByAction(template, "RescheduleManagedAppointmentFunction"),
    {
      "dynamodb:DeleteItem": ["SLOT#*"],
      "dynamodb:GetItem": ["APPOINTMENT#*", "ACCOUNT#*", "CLINIC#*", "USER#*"],
      "dynamodb:PutItem": ["SLOT#*"],
      "dynamodb:Query (índice)": ["CLINIC#*"],
      "dynamodb:UpdateItem": ["APPOINTMENT#*"],
    },
  );
  const policy = policyFor(template, "RescheduleManagedAppointmentFunction");
  assert.ok(
    policy.includes(":template/BackendTest-appointment-rescheduled-patient"),
  );
  assert.ok(
    policy.includes(":template/BackendTest-appointment-rescheduled-doctor"),
  );
  assert.ok(!policy.includes("appointment-cancelled"));
});

test("cancelar desde el link sólo lee la cita, el plan, la sede y el médico, sin la ficha, cancela la cita, libera su horario y manda sus dos correos", () => {
  const template = synthesizeBackend();

  assert.deepEqual(
    accessByAction(template, "CancelManagedAppointmentFunction"),
    {
      "dynamodb:DeleteItem": ["SLOT#*"],
      "dynamodb:GetItem": ["APPOINTMENT#*", "ACCOUNT#*", "CLINIC#*", "USER#*"],
      "dynamodb:UpdateItem": ["APPOINTMENT#*"],
    },
  );
  const policy = policyFor(template, "CancelManagedAppointmentFunction");
  assert.ok(
    policy.includes(":template/BackendTest-appointment-cancelled-patient"),
  );
  assert.ok(
    policy.includes(":template/BackendTest-appointment-cancelled-doctor"),
  );
  assert.ok(!policy.includes("appointment-rescheduled"));
});

test("la lista y la búsqueda de pacientes leen el plan, las fichas de la cuenta y las citas de cada paciente, y en la organización sus sedes, sin escribir nada", () => {
  const template = synthesizeBackend();

  for (const [scope, gsi1] of [
    ["Clinic", ["ACCOUNT#*"]],
    ["Organization", ["ACCOUNT#*", "ORG#*"]],
  ] as const) {
    for (const action of ["List", "Search"]) {
      const name = `${action}${scope}PatientsFunction`;
      const access = accessByAction(template, name);
      assert.deepEqual(access["dynamodb:Query (índice)"], gsi1, name);
      assert.deepEqual(access["dynamodb:Query (índice GSI2)"], ["PATIENT#*"]);
      assert.ok(access["dynamodb:GetItem"]?.includes("ACCOUNT#*"), name);
      for (const write of [
        "dynamodb:PutItem",
        "dynamodb:UpdateItem",
        "dynamodb:DeleteItem",
      ]) {
        assert.equal(access[write], undefined, `${name} ${write}`);
      }
    }
  }
});

test("la ficha de un paciente lee el plan, la ficha, las sedes y los médicos de su historial y las citas del paciente, y en la organización sus sedes, sin escribir nada", () => {
  const template = synthesizeBackend();

  for (const [name, gsi1] of [
    ["GetClinicPatientFunction", undefined],
    ["GetOrganizationPatientFunction", ["ORG#*"]],
  ] as const) {
    const access = accessByAction(template, name);
    assert.deepEqual(access["dynamodb:Query (índice)"], gsi1, name);
    assert.deepEqual(access["dynamodb:Query (índice GSI2)"], ["PATIENT#*"]);
    for (const prefix of ["ACCOUNT#*", "PATIENT#*", "CLINIC#*", "USER#*"]) {
      assert.ok(
        access["dynamodb:GetItem"]?.includes(prefix),
        `${name} ${prefix}`,
      );
    }
    for (const write of [
      "dynamodb:PutItem",
      "dynamodb:UpdateItem",
      "dynamodb:DeleteItem",
      "dynamodb:BatchWriteItem",
      "dynamodb:ConditionCheckItem",
    ]) {
      assert.equal(access[write], undefined, `${name} ${write}`);
    }
  }
});

test("la única ruta PATCH es editar la ficha, en la sede y en la organización, y sólo cambia la ficha de la cuenta", () => {
  const template = synthesizeBackend();

  const patchRoutes = Object.values(
    template.findResources("AWS::ApiGateway::Method", {
      Properties: { HttpMethod: "PATCH" },
    }),
  ).map(({ Properties }) => resourcePath(template, Properties.ResourceId.Ref));
  assert.deepEqual(patchRoutes.sort(), [
    "/api/clinics/{resourceId}/patients/{patientId}",
    "/api/organizations/{resourceId}/patients/{patientId}",
  ]);

  for (const [name, gsi1] of [
    ["UpdateClinicPatientFunction", undefined],
    ["UpdateOrganizationPatientFunction", ["ORG#*"]],
  ] as const) {
    const access = accessByAction(template, name);
    assert.deepEqual(access["dynamodb:UpdateItem"], ["PATIENT#*"], name);
    assert.deepEqual(access["dynamodb:Query (índice)"], gsi1, name);
    assert.deepEqual(
      access["dynamodb:Query (índice GSI2)"],
      ["PATIENT#*"],
      name,
    );
    for (const prefix of ["ACCOUNT#*", "PATIENT#*"]) {
      assert.ok(
        access["dynamodb:GetItem"]?.includes(prefix),
        `${name} ${prefix}`,
      );
    }
    // La sede sólo la lee la policy de la ruta de sede.
    assert.equal(
      access["dynamodb:GetItem"]?.includes("CLINIC#*"),
      name === "UpdateClinicPatientFunction",
      name,
    );
    for (const write of [
      "dynamodb:PutItem",
      "dynamodb:DeleteItem",
      "dynamodb:BatchWriteItem",
      "dynamodb:ConditionCheckItem",
    ]) {
      assert.equal(access[write], undefined, `${name} ${write}`);
    }
  }
});

test("las listas de usuarios sólo las usa un ADMIN del recurso, leen las membership del índice y a las personas por su clave, sin escribir nada", () => {
  const template = synthesizeBackend();

  for (const [name, index, getItems] of [
    ["ListClinicUsersFunction", ["CLINIC#*"], ["USER#*"]],
    [
      "ListOrganizationUsersFunction",
      ["ORG#*", "CLINIC#*"],
      ["USER#*", "CLINIC#*"],
    ],
  ] as const) {
    const access = accessByAction(template, name);
    assert.deepEqual(access["dynamodb:Query (índice)"], index, name);
    for (const prefix of getItems) {
      assert.ok(
        access["dynamodb:GetItem"]?.includes(prefix),
        `${name} ${prefix}`,
      );
    }
    for (const write of [
      "dynamodb:PutItem",
      "dynamodb:UpdateItem",
      "dynamodb:DeleteItem",
      "dynamodb:ConditionCheckItem",
    ]) {
      assert.equal(access[write], undefined, `${name} ${write}`);
    }
    const { Variables } = functionProperties(template, name).Environment;
    assert.deepEqual(JSON.parse(Variables.ROUTE_POLICY).roles, ["ADMIN"], name);
  }
});

test("buscar a una persona sólo lo hace un ADMIN de la organización, lee la cuenta, sus membership, su correo, las sedes y sus citas, sin escribir nada", () => {
  const template = synthesizeBackend();
  const name = "LookupOrganizationUserFunction";

  const access = accessByAction(template, name);
  assert.deepEqual(access["dynamodb:Query (índice)"], [
    "ORG#*",
    "CLINIC#*",
    "USER_EMAIL#*",
  ]);
  assert.ok(access["dynamodb:GetItem"]?.includes("ACCOUNT#*"));
  assert.ok(access["dynamodb:Query"]?.includes("USER#*"));
  for (const write of [
    "dynamodb:PutItem",
    "dynamodb:UpdateItem",
    "dynamodb:DeleteItem",
    "dynamodb:ConditionCheckItem",
  ]) {
    assert.equal(access[write], undefined, write);
  }
  const { Variables } = functionProperties(template, name).Environment;
  const policy = JSON.parse(Variables.ROUTE_POLICY);
  assert.equal(policy.resourceType, "ORGANIZATION");
  assert.deepEqual(policy.roles, ["ADMIN"]);
});

test("invitar a una sede sólo lo hace un ADMIN de la sede, escribe a la persona, su membership y su invitación, crea su usuario de Cognito y manda sólo su plantilla", () => {
  const template = synthesizeBackend();
  const name = "InviteClinicUserFunction";

  const access = accessByAction(template, name);
  assert.deepEqual(access["dynamodb:Query (índice)"], ["USER_EMAIL#*"]);
  assert.deepEqual(access["dynamodb:PutItem"], ["USER#*", "INVITATION#*"]);
  assert.deepEqual(access["dynamodb:DeleteItem"], ["INVITATION#*"]);
  assert.ok(access["dynamodb:Query"]?.includes("USER#*"));
  assert.equal(access["dynamodb:UpdateItem"], undefined);
  assert.deepEqual(access["dynamodb:GetItem"]?.sort(), [
    "ACCOUNT#*",
    "CLINIC#*",
  ]);

  const policy = policyFor(template, name);
  assert.ok(policy.includes("cognito-idp:AdminCreateUser"));
  assert.ok(policy.includes("cognito-idp:AdminDeleteUser"));
  assert.ok(policy.includes("cognito-idp:AdminGetUser"));
  assert.equal(policy.includes("cognito-idp:AdminSetUserPassword"), false);
  assert.equal(policy.includes("cognito-idp:AdminInitiateAuth"), false);
  assert.ok(policy.includes(":template/BackendTest-user-invitation"));
  assert.equal(policy.includes(":template/BackendTest-password-reset"), false);

  const { Variables } = functionProperties(template, name).Environment;
  assert.equal(Variables.INVITATION_TEMPLATE, "BackendTest-user-invitation");
  const routePolicy = JSON.parse(Variables.ROUTE_POLICY);
  assert.equal(routePolicy.resourceType, "CLINIC");
  assert.deepEqual(routePolicy.roles, ["ADMIN"]);
});

test("invitar a la organización sólo lo hace un ADMIN de ella, y además de lo de la sede lee sus sedes y sus citas y quita las membership de médico al bajar a un administrador", () => {
  const template = synthesizeBackend();
  const name = "InviteOrganizationUserFunction";

  const access = accessByAction(template, name);
  assert.deepEqual(access["dynamodb:Query (índice)"], [
    "USER_EMAIL#*",
    "ORG#*",
    "CLINIC#*",
  ]);
  assert.deepEqual(access["dynamodb:GetItem"]?.sort(), [
    "ACCOUNT#*",
    "CLINIC#*",
    "ORG#*",
  ]);
  assert.deepEqual(access["dynamodb:PutItem"], ["USER#*", "INVITATION#*"]);
  assert.deepEqual(access["dynamodb:DeleteItem"], ["USER#*", "INVITATION#*"]);
  assert.equal(access["dynamodb:UpdateItem"], undefined);

  const policy = policyFor(template, name);
  for (const action of [
    "cognito-idp:AdminCreateUser",
    "cognito-idp:AdminDeleteUser",
    "cognito-idp:AdminGetUser",
  ]) {
    assert.ok(policy.includes(action), action);
  }
  assert.ok(policy.includes(":template/BackendTest-user-invitation"));

  const routePolicy = JSON.parse(
    functionProperties(template, name).Environment.Variables.ROUTE_POLICY,
  );
  assert.equal(routePolicy.resourceType, "ORGANIZATION");
  assert.deepEqual(routePolicy.roles, ["ADMIN"]);
});

test("reservar desde el portal sólo lee lo que necesita, escribe los ítems de la reserva, consulta las sedes del índice y manda sus correos", () => {
  const template = synthesizeBackend();

  assert.deepEqual(accessByAction(template, "ReserveAppointmentFunction"), {
    "dynamodb:ConditionCheckItem": ["PATIENT_DOCUMENT#*"],
    "dynamodb:GetItem": [
      "CLINIC#*",
      "USER#*",
      "ACCOUNT#*",
      "PATIENT_DOCUMENT#*",
      "BOOKINGS#*",
    ],
    "dynamodb:PutItem": [
      "PATIENT#*",
      "PATIENT_DOCUMENT#*",
      "SLOT#*",
      "APPOINTMENT#*",
      "MISSED_BOOKINGS#*",
    ],
    "dynamodb:Query": ["MISSED_BOOKINGS#*"],
    "dynamodb:Query (índice)": ["CLINIC#*"],
    "dynamodb:UpdateItem": ["BOOKINGS#*"],
  });
  const policy = policyFor(template, "ReserveAppointmentFunction");
  assert.ok(policy.includes("/index/GSI1"));
  assert.ok(policy.includes(":template/BackendTest-appointment-confirmed"));
  assert.ok(policy.includes(":template/BackendTest-monthly-cap-warning"));
  assert.ok(policy.includes(":template/BackendTest-monthly-cap-reached"));
  assert.equal(policy.includes(":template/BackendTest-sign-up-code"), false);
  const { Variables } = functionProperties(
    template,
    "ReserveAppointmentFunction",
  ).Environment;
  assert.equal(
    Variables.APPOINTMENT_CONFIRMED_TEMPLATE,
    "BackendTest-appointment-confirmed",
  );
  assert.equal(
    Variables.MONTHLY_CAP_WARNING_TEMPLATE,
    "BackendTest-monthly-cap-warning",
  );
  assert.equal(
    Variables.MONTHLY_CAP_REACHED_TEMPLATE,
    "BackendTest-monthly-cap-reached",
  );
  assert.ok(Variables.FRONTEND_URL);
  assert.equal(Variables.ROUTE_POLICY, undefined);
});

test("el estado del link sólo lee la sede, el plan y las reservas del mes, y la reserva perdida además los médicos y sus propias reservas perdidas", () => {
  const template = synthesizeBackend();

  assert.deepEqual(accessByAction(template, "GetBookingStatusFunction"), {
    "dynamodb:GetItem": ["CLINIC#*", "ACCOUNT#*", "BOOKINGS#*"],
  });
  assert.deepEqual(accessByAction(template, "RecordMissedBookingFunction"), {
    "dynamodb:GetItem": ["CLINIC#*", "USER#*", "ACCOUNT#*", "BOOKINGS#*"],
    "dynamodb:PutItem": ["MISSED_BOOKINGS#*"],
    "dynamodb:Query": ["MISSED_BOOKINGS#*"],
    "dynamodb:Query (índice)": ["CLINIC#*"],
  });
  assert.equal(
    policyFor(template, "GetBookingStatusFunction").includes("/index/"),
    false,
  );
});
