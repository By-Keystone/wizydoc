import type { DynamoDBDocumentClient } from "@aws-sdk/lib-dynamodb";
import { App } from "aws-cdk-lib";
import { Template } from "aws-cdk-lib/assertions";
import { BackendStack } from "../infra/backend-stack";
import type { RoutePolicy } from "../src/authorization/application/authorize-request.usecase";
import type { IClinicSchedules } from "../src/subdomains/organizations/application/ports/clinic-schedules.port";
import type {
  BookingClinic,
  ClinicDoctorMembership,
  DoctorName,
  IBookingDirectory,
} from "../src/subdomains/appointments/application/ports/booking-directory.port";
import type {
  ClinicDayAppointment,
  ClinicDayPatient,
  IClinicDay,
} from "../src/subdomains/appointments/application/ports/clinic-day.port";
import type { ScheduleBlock } from "../src/subdomains/appointments/domain/slots";
import type { IAccountPlans } from "../src/subdomains/appointments/application/ports/account-plans.port";
import type {
  IOwnerContacts,
  OwnerContact,
} from "../src/subdomains/appointments/application/ports/owner-contacts.port";
import type {
  CapNoticeKind,
  MonthUsage,
} from "../src/subdomains/appointments/domain/cap-notice";
import type {
  AppointmentConfirmation,
  MonthlyCapNotice,
  IAppointmentEmails,
} from "../src/subdomains/appointments/application/ports/appointment-emails.port";
import type { AccountPlan } from "../src/subdomains/appointments/domain/monthly-cap";
import { MAX_RESCHEDULES } from "../src/subdomains/appointments/domain/self-management";
import {
  clinicMonthOf,
  toWallTime,
  type WallTime,
  wallTimeToInstant,
} from "../src/clinic-time";
import type {
  IMissedBookings,
  MissedBookingOutcome,
} from "../src/subdomains/appointments/application/ports/missed-bookings.port";
import {
  type Appointment,
  BLOCKING_STATUSES,
} from "../src/subdomains/appointments/domain/appointment.entity";
import type {
  Patient,
  PatientDocument,
} from "../src/subdomains/appointments/domain/patient.entity";
import type {
  Booking,
  BookingOutcome,
  Cancellation,
  IAppointments,
  Reschedule,
} from "../src/subdomains/appointments/domain/repository/appointment.repository";
import type { IAccountOwners } from "../src/subdomains/accounts/application/ports/account-owners.port";
import type { ISubscriptions } from "../src/subdomains/accounts/domain/repository/subscription.repository";
import type {
  Plan,
  Subscription,
} from "../src/subdomains/accounts/domain/subscription.entity";
import type { IIdempotentResponses } from "../src/subdomains/organizations/application/ports/idempotent-responses.port";
import type {
  CreateAccountOrganizationOutcome,
  CreateOrganizationOutcome,
  IOrganizations,
} from "../src/subdomains/organizations/domain/repository/organization.repository";
import type {
  IOrganizationDirectory,
  ClinicInOrganization,
  OrganizationName,
  OrganizationWithClinics,
} from "../src/subdomains/organizations/domain/repository/organization-directory.repository";
import type { IDoctorSpecialties } from "../src/subdomains/organizations/domain/repository/doctor-specialties.repository";
import type {
  AccountOrganization,
  OwnerOrganization,
} from "../src/subdomains/organizations/domain/organization.entity";
import { normalizeOrganizationName } from "../src/subdomains/organizations/domain/organization-name";
import type { ISchedules } from "../src/subdomains/doctors/domain/repository/schedule.repository";
import type { Schedule } from "../src/subdomains/doctors/domain/schedule.entity";
import type { WeeklyScheduleVO } from "../src/subdomains/doctors/domain/value-objects/weekly-schedule.vo";
import type { IUserProfiles } from "../src/subdomains/users/domain/repository/user-profile.repository";
import type { PersonalData } from "../src/subdomains/users/domain/user.entity";
import type {
  AccountOverview,
  IAccountOverviews,
} from "../src/subdomains/users/application/ports/account-overview.port";
import type { CognitoIdentityProviderClient } from "@aws-sdk/client-cognito-identity-provider";
import type { SendEmailCommandInput, SESv2Client } from "@aws-sdk/client-sesv2";
import type { Account } from "../src/subdomains/users/domain/account.entity";
import type { IAccountExistsNotices } from "../src/subdomains/users/application/ports/account-exists-notices.port";
import type {
  ISessionProvider,
  PasswordCheck,
  RefreshedSession,
  Session,
  SignInAttempt,
  SignInCredentials,
  StartSessionInput,
} from "../src/subdomains/users/application/ports/session-provider.port";
import type { ISignUpVerificationTokenRepository } from "../src/subdomains/users/domain/repository/sign-up-verification-token.repository";
import type { VerificationToCommit } from "../src/subdomains/users/domain/repository/user.repository";
import type { IIpRateLimit } from "../src/subdomains/users/application/ports/ip-rate-limit.port";
import type {
  CreateUserIfAbsentInput,
  IIdentityProvider,
} from "../src/subdomains/users/application/ports/identity-provider.port";
import type { ISignUpEmails } from "../src/subdomains/users/application/ports/sign-up-emails.port";
import type { ISignUpCodeRepository } from "../src/subdomains/users/domain/repository/sign-up-code.repository";
import {
  SIGN_UP_CODE_MAX_ATTEMPTS,
  type SignUpCode,
} from "../src/subdomains/users/domain/sign-up-code.entity";
import type { SignUpVerificationToken } from "../src/subdomains/users/domain/sign-up-verification-token.entity";
import type { PrivateApiGatewayEvent } from "../src/http/api-gateway";
import type {
  ISessionRepository,
  UserWithMemberships,
} from "../src/authorization/domain/repository/session.repository";
import type { Membership } from "../src/authorization/domain/membership.entity";
import type { IClinicOrganizations } from "../src/authorization/application/ports/clinic-organizations.port";
import type { IUserRepository } from "../src/subdomains/users/domain/repository/user.repository";
import type { TermsAcceptance } from "../src/subdomains/users/domain/terms-acceptance.entity";
import type { User } from "../src/subdomains/users/domain/user.entity";
import {
  type EmailVO,
  emailSchema,
} from "../src/subdomains/users/domain/value-objects/email.vo";
import { SesSignUpEmails } from "../src/subdomains/users/infrastructure/email/ses/sign-up-emails";

export const COGNITO_SUB = "4b1c7a2e-0000-4000-8000-000000000001";
export const FROM_ADDRESS = "WizyDoc <no-reply@wizydoc.app>";
export const TEMPLATES_STACK_NAME = "Test";
export const TEMPLATE_NAMES = {
  accountExists: `${TEMPLATES_STACK_NAME}-account-exists`,
  signUpCode: `${TEMPLATES_STACK_NAME}-sign-up-code`,
};

export class InMemorySignUpVerificationTokens
  implements ISignUpVerificationTokenRepository
{
  private readonly tokens = new Map<string, SignUpVerificationToken>();

  add(verificationToken: SignUpVerificationToken): void {
    this.tokens.set(verificationToken.tokenHash, verificationToken);
  }

  async isValidFor(email: EmailVO, tokenHash: string): Promise<boolean> {
    return this.isUsable(email, tokenHash);
  }

  consume(email: EmailVO, tokenHash: string): boolean {
    if (!this.isUsable(email, tokenHash)) return false;
    this.tokens.delete(tokenHash);
    return true;
  }

  private isUsable(email: EmailVO, tokenHash: string): boolean {
    const stored = this.tokens.get(tokenHash);
    return stored?.email === email && stored.expiresAt.getTime() > Date.now();
  }
}

export class RecordingSessions implements Pick<ISessionProvider, "start"> {
  readonly started: StartSessionInput[] = [];
  failure?: Error;

  async start(input: StartSessionInput): Promise<Session> {
    this.started.push(input);
    if (this.failure) throw this.failure;
    return {
      idToken: "id-token",
      accessToken: "access-token",
      refreshToken: "refresh-token",
      expiresIn: 3600,
    };
  }
}

export class InMemoryUsers implements IUserRepository, ISessionRepository {
  readonly users: User[];
  readonly createdUsers: User[] = [];
  readonly createdAccounts: Account[] = [];
  readonly memberships = new Map<string, Membership[]>();
  // El ítem del usuario de `users` todavía no guarda `OnboardingCompletedAt`
  // (llega con la ruta de terminar el onboarding): las pruebas de la policy
  // marcan aquí a quien no lo terminó.
  readonly incompleteOnboarding = new Set<string>();
  readonly termsAcceptances: TermsAcceptance[] = [];
  failOnCreate = false;
  failOnRead = false;

  constructor(
    existingUsers: User[] = [],
    private readonly verificationTokens?: InMemorySignUpVerificationTokens,
  ) {
    this.users = [...existingUsers];
  }

  async createConfirmed(
    user: User,
    account: Account,
    { email, tokenHash }: VerificationToCommit,
    termsAcceptance?: TermsAcceptance,
  ): Promise<boolean> {
    if (this.failOnCreate) throw new Error("DynamoDB no disponible");
    if (!this.verificationTokens?.consume(email, tokenHash)) return false;
    this.users.push(user);
    this.createdUsers.push(user);
    this.createdAccounts.push(account);
    if (termsAcceptance) this.termsAcceptances.push(termsAcceptance);
    return true;
  }

  async existsByEmail(email: EmailVO): Promise<boolean> {
    return this.users.some((user) => user.email === email);
  }

  async findPasswordResetRecipient(email: EmailVO) {
    const user = this.users.find((candidate) => candidate.email === email);
    return user ? { id: user.id, givenName: user.givenName } : undefined;
  }

  async findCognitoSub(userId: string) {
    return this.users.find(({ id }) => id === userId)?.cognitoSub;
  }

  async isConfirmed(cognitoSub: string): Promise<boolean> {
    if (this.failOnRead) throw new Error("DynamoDB no disponible");
    return this.users.some(
      (user) => user.cognitoSub === cognitoSub && user.confirmed,
    );
  }

  async findByCognitoSubWithMemberships(
    cognitoSub: string,
  ): Promise<UserWithMemberships | undefined> {
    if (this.failOnRead) throw new Error("DynamoDB no disponible");
    const user = this.users.find(
      (existing) => existing.cognitoSub === cognitoSub,
    );
    if (!user) return undefined;
    return {
      user: {
        id: user.id,
        email: user.email,
        confirmed: user.confirmed,
        accountId: user.accountId,
        onboardingCompleted: !this.incompleteOnboarding.has(user.id),
        cognitoSub: user.cognitoSub,
      },
      memberships: this.memberships.get(user.id) ?? [],
    };
  }
}

export class InMemoryAccountOverviews implements IAccountOverviews {
  readonly accounts = new Map<string, AccountOverview>();

  async findByAccountId(
    accountId: string,
  ): Promise<AccountOverview | undefined> {
    return this.accounts.get(accountId);
  }
}

export class InMemoryClinicOrganizations implements IClinicOrganizations {
  readonly organizationIds = new Map<string, string>();
  reads = 0;

  async findOrganizationId(clinicId: string): Promise<string | undefined> {
    this.reads += 1;
    return this.organizationIds.get(clinicId);
  }
}

export const privateEvent = ({
  sub = COGNITO_SUB,
  resourceId,
  ...overrides
}: {
  sub?: unknown;
  resourceId?: string;
} & Partial<PrivateApiGatewayEvent> = {}): PrivateApiGatewayEvent => ({
  body: null,
  headers: {},
  pathParameters: resourceId ? { resourceId } : null,
  requestContext: { authorizer: { claims: { sub } } },
  ...overrides,
});

export class FakeClock {
  readonly waits: number[] = [];

  constructor(private current = Date.UTC(2026, 10, 9, 12, 0, 0)) {}

  now = (): number => this.current;

  advance(milliseconds: number): void {
    this.current += milliseconds;
  }

  wait = async (milliseconds: number): Promise<void> => {
    this.waits.push(milliseconds);
    this.advance(milliseconds);
  };
}

interface CognitoAccount {
  cognitoSub: string;
  password: string;
}

const SESSION_EXPIRES_IN_SECONDS = 900;

export class InMemoryCognitoSessions
  implements
    Pick<
      ISessionProvider,
      "signIn" | "refresh" | "revoke" | "checkPassword" | "start"
    >,
    Pick<IIdentityProvider, "setPassword" | "signOutEverywhere">
{
  readonly usernames: string[] = [];
  readonly issuedRefreshTokens: string[] = [];
  readonly revokedRefreshTokens: string[] = [];
  failOnSignIn?: Error;
  readonly refreshedWith: string[] = [];
  failOnRevoke?: Error;
  failOnRefresh?: Error;
  unknownEmailLatency = 120;
  wrongPasswordLatency = 300;
  acceptedLatency = 500;
  revokeLatency = 200;
  private readonly accounts = new Map<string, CognitoAccount>();
  private readonly lockedOutEmails = new Set<string>();
  private readonly expiredRefreshTokens = new Set<string>();

  constructor(private readonly clock: FakeClock = new FakeClock()) {}

  addAccount(email: string, password: string, cognitoSub = COGNITO_SUB): void {
    this.accounts.set(email, { cognitoSub, password });
  }

  expire(refreshToken: string): void {
    this.expiredRefreshTokens.add(refreshToken);
  }

  lockOut(email: string): void {
    this.lockedOutEmails.add(email);
  }

  async signIn({ email, password }: SignInCredentials): Promise<SignInAttempt> {
    this.usernames.push(email);
    if (this.failOnSignIn) throw this.failOnSignIn;
    const account = this.accounts.get(email);
    if (account && this.lockedOutEmails.has(email)) {
      return { kind: "locked-out" };
    }
    if (!account) {
      this.clock.advance(this.unknownEmailLatency);
      return { kind: "rejected" };
    }
    if (account.password !== password) {
      this.clock.advance(this.wrongPasswordLatency);
      return { kind: "rejected" };
    }
    this.clock.advance(this.acceptedLatency);
    const refreshToken = `refresh-token-${this.issuedRefreshTokens.length + 1}`;
    this.issuedRefreshTokens.push(refreshToken);
    this.refreshTokenOwners.set(refreshToken, account.cognitoSub);
    return {
      kind: "accepted",
      cognitoSub: account.cognitoSub,
      session: {
        idToken: "id-token",
        accessToken: "access-token",
        refreshToken,
        expiresIn: SESSION_EXPIRES_IN_SECONDS,
      },
    };
  }

  async refresh(refreshToken: string): Promise<RefreshedSession | undefined> {
    this.refreshedWith.push(refreshToken);
    if (this.failOnRefresh) throw this.failOnRefresh;
    const isValid =
      this.issuedRefreshTokens.includes(refreshToken) &&
      !this.revokedRefreshTokens.includes(refreshToken) &&
      !this.expiredRefreshTokens.has(refreshToken);
    if (!isValid) return undefined;
    return {
      idToken: "id-token-renovado",
      accessToken: "access-token-renovado",
      expiresIn: SESSION_EXPIRES_IN_SECONDS,
    };
  }

  async revoke(refreshToken: string): Promise<void> {
    this.clock.advance(this.revokeLatency);
    if (this.failOnRevoke) throw this.failOnRevoke;
    this.revokedRefreshTokens.push(refreshToken);
  }

  // Lo que hace Cognito al cambiar la contraseña (docs/spec/change-password),
  // sobre las mismas cuentas, para probar el antes y el después.
  readonly passwordChanges: string[] = [];
  readonly checkedSubs: string[] = [];
  failOnSignOutEverywhere?: Error;
  failOnStart?: Error;
  private readonly refreshTokenOwners = new Map<string, string>();

  private accountOf(cognitoSub: string): [string, CognitoAccount] {
    const entry = [...this.accounts].find(
      ([, account]) => account.cognitoSub === cognitoSub,
    );
    if (!entry) throw new Error(`No hay cuenta con el sub ${cognitoSub}`);
    return entry;
  }

  async checkPassword({
    cognitoSub,
    password,
  }: StartSessionInput): Promise<PasswordCheck> {
    this.checkedSubs.push(cognitoSub);
    const [email, account] = this.accountOf(cognitoSub);
    if (this.lockedOutEmails.has(email)) return "locked-out";
    return account.password === password ? "accepted" : "rejected";
  }

  async start({ cognitoSub, password }: StartSessionInput): Promise<Session> {
    const [email] = this.accountOf(cognitoSub);
    if (this.failOnStart) throw this.failOnStart;
    const attempt = await this.signIn({ email: email as EmailVO, password });
    if (attempt.kind !== "accepted") throw new Error("Contraseña rechazada");
    return attempt.session;
  }

  async setPassword(cognitoSub: string, password: string): Promise<void> {
    this.accountOf(cognitoSub)[1].password = password;
    this.passwordChanges.push(cognitoSub);
  }

  async signOutEverywhere(cognitoSub: string): Promise<void> {
    this.accountOf(cognitoSub);
    if (this.failOnSignOutEverywhere) throw this.failOnSignOutEverywhere;
    this.revokedRefreshTokens.push(
      ...this.issuedRefreshTokens.filter(
        (token) => this.refreshTokenOwners.get(token) === cognitoSub,
      ),
    );
  }
}

export const idTokenFor = (sub: unknown): string =>
  [
    Buffer.from(JSON.stringify({ alg: "RS256" })).toString("base64url"),
    Buffer.from(JSON.stringify({ sub })).toString("base64url"),
    "firma",
  ].join(".");

export class InMemorySignUpCodes implements ISignUpCodeRepository {
  readonly saved: SignUpCode[] = [];
  readonly attemptsCounted: string[] = [];
  readonly verificationTokens: SignUpVerificationToken[] = [];
  private readonly current = new Map<string, SignUpCode>();

  isOnCooldown: boolean;

  constructor(isOnCooldown = false) {
    this.isOnCooldown = isOnCooldown;
  }

  async saveUnlessRequestedRecently(signUpCode: SignUpCode): Promise<boolean> {
    if (this.isOnCooldown) return false;
    this.saved.push(signUpCode);
    this.current.set(signUpCode.email, { ...signUpCode });
    return true;
  }

  async registerAttemptAndReadCodeHash(
    email: EmailVO,
  ): Promise<string | undefined> {
    const signUpCode = this.current.get(email);
    const canBeTried =
      signUpCode &&
      signUpCode.attempts < SIGN_UP_CODE_MAX_ATTEMPTS &&
      signUpCode.expiresAt.getTime() > Date.now();
    if (!canBeTried) return undefined;
    signUpCode.attempts += 1;
    this.attemptsCounted.push(email);
    return signUpCode.codeHash;
  }

  async spendForVerificationToken(
    email: EmailVO,
    codeHash: string,
    verificationToken: SignUpVerificationToken,
  ): Promise<boolean> {
    if (this.current.get(email)?.codeHash !== codeHash) return false;
    this.current.delete(email);
    this.verificationTokens.push(verificationToken);
    return true;
  }
}

export class InMemoryAccountExistsNotices implements IAccountExistsNotices {
  readonly registered: string[] = [];

  isOnCooldown: boolean;

  constructor(isOnCooldown = false) {
    this.isOnCooldown = isOnCooldown;
  }

  async tryRegister(email: EmailVO): Promise<boolean> {
    if (this.isOnCooldown) return false;
    this.registered.push(email);
    return true;
  }
}

export class InMemoryIdentityProvider implements IIdentityProvider {
  readonly createdEmails: string[] = [];
  readonly passwords: string[] = [];
  readonly deletedSubs: string[] = [];
  failOnDelete = false;

  constructor(private readonly emailExists = false) {}

  async createUserIfAbsent(
    input: CreateUserIfAbsentInput,
  ): Promise<string | undefined> {
    if (this.emailExists || this.createdEmails.includes(input.email)) {
      return undefined;
    }
    this.createdEmails.push(input.email);
    this.passwords.push(input.password);
    return this.createdEmails.length === 1
      ? COGNITO_SUB
      : `${COGNITO_SUB.slice(0, -1)}${this.createdEmails.length}`;
  }

  async deleteUser(cognitoSub: string): Promise<void> {
    if (this.failOnDelete) throw new Error("Cognito no disponible");
    this.deletedSubs.push(cognitoSub);
  }

  // El cambio de contraseña se prueba con InMemoryCognitoSessions.
  async setPassword(): Promise<void> {}

  async signOutEverywhere(): Promise<void> {}
}

export interface SentEmail {
  kind: "sign-up-code" | "account-exists";
  to: string;
  code?: string;
}

export class RecordingEmails implements ISignUpEmails {
  readonly sent: SentEmail[] = [];
  failOnSend = false;

  async sendSignUpCode({ email, code }: SignUpCode): Promise<void> {
    if (this.failOnSend) throw new Error("SES no disponible");
    this.sent.push({ kind: "sign-up-code", to: email, code });
  }

  async sendAccountExists(email: EmailVO): Promise<void> {
    if (this.failOnSend) throw new Error("SES no disponible");
    this.sent.push({ kind: "account-exists", to: email });
  }
}

export const capturingSes = () => {
  const inputs: SendEmailCommandInput[] = [];
  const sesClient = {
    send: async (command: { input: SendEmailCommandInput }) => {
      inputs.push(command.input);
      return {};
    },
  } as unknown as SESv2Client;
  return { sesClient, inputs };
};

export const emailsFor = (sesClient: SESv2Client) =>
  new SesSignUpEmails(sesClient, {
    fromAddress: FROM_ADDRESS,
    frontendUrl: "https://app.wizydoc.app/",
    templates: TEMPLATE_NAMES,
  });

export const templateDataOf = (
  input: SendEmailCommandInput,
): Record<string, string> =>
  JSON.parse(input.Content?.Template?.TemplateData ?? "{}");

export class AllowingFirstAttempts implements IIpRateLimit {
  readonly ipAddresses: (string | undefined)[] = [];

  constructor(private readonly allowedSends: number) {}

  async tryRegister(ipAddress: string | undefined): Promise<boolean> {
    this.ipAddresses.push(ipAddress);
    return this.ipAddresses.length <= this.allowedSends;
  }
}

export class CountingIpRateLimit implements IIpRateLimit {
  readonly ipAddresses: (string | undefined)[] = [];

  constructor(private readonly isAllowed = true) {}

  async tryRegister(ipAddress: string | undefined): Promise<boolean> {
    this.ipAddresses.push(ipAddress);
    return this.isAllowed;
  }
}

export const buildUser = (overrides: Partial<User> = {}): User => ({
  id: "01M6MSQWFCK15Q3X04AQEQ0S8Q",
  email: emailSchema.parse("ana@clinica.pe"),
  confirmed: true,
  accountId: "01M6MSQWFCK15Q3X04AQEQ0S9R",
  cognitoSub: COGNITO_SUB,
  ...overrides,
});

export interface SentCommand {
  name: string;
  input: Record<string, unknown>;
}

export const cognitoClient = (responses: Record<string, unknown>) => {
  const sent: SentCommand[] = [];
  const client = {
    send: async (command: {
      constructor: { name: string };
      input: Record<string, unknown>;
    }) => {
      const name = command.constructor.name;
      sent.push({ name, input: command.input });
      const response = responses[name];
      if (response instanceof Error) throw response;
      return response ?? {};
    },
  } as unknown as CognitoIdentityProviderClient;
  return { client, sent };
};

export const capturingClient = ({
  failure,
  response = {},
}: {
  failure?: Error;
  response?: unknown;
} = {}) => {
  const inputs: unknown[] = [];
  const client = {
    send: async (command: { input: unknown }) => {
      inputs.push(command.input);
      if (failure) throw failure;
      return response;
    },
  } as unknown as DynamoDBDocumentClient;
  return { client, inputs };
};

export const sequenceClient = (...responses: unknown[]) => {
  const inputs: unknown[] = [];
  const client = {
    send: async (command: { input: unknown }) => {
      inputs.push(command.input);
      return responses.shift();
    },
  } as unknown as DynamoDBDocumentClient;
  return { client, inputs };
};

// Los datos personales viven en el mismo usuario que InMemoryUsers, así que
// guardar aquí cambia lo que ven las demás pruebas del flujo.
export class InMemoryUserProfiles implements IUserProfiles {
  readonly saved: { userId: string; personalData: PersonalData }[] = [];

  constructor(private readonly users: InMemoryUsers) {}

  async savePersonalData(
    userId: string,
    personalData: PersonalData,
  ): Promise<void> {
    const user = this.users.users.find(({ id }) => id === userId);
    if (!user) throw new Error("El usuario no existe.");
    Object.assign(user, personalData);
    this.saved.push({ userId, personalData });
  }

  readonly completedAt = new Map<string, Date>();

  // Igual que el ítem real: la primera fecha se conserva, y la sesión pasa a
  // ver el onboarding terminado.
  async completeOnboarding(userId: string, completedAt: Date): Promise<void> {
    if (!this.completedAt.has(userId))
      this.completedAt.set(userId, completedAt);
    this.users.incompleteOnboarding.delete(userId);
  }

  async findPersonalData(userId: string): Promise<Partial<PersonalData>> {
    const user = this.users.users.find(({ id }) => id === userId);
    return {
      givenName: user?.givenName,
      familyName: user?.familyName,
      phone: user?.phone,
      treatment: user?.treatment,
    };
  }
}

// La policy que la ruta declara en el stack, para probar la ruta con la misma
// policy que se despliega.
export const readDeclaredPolicy = (functionName: string): RoutePolicy => {
  const stack = new BackendStack(
    new App({ context: { "aws:cdk:bundling-stacks": [] } }),
    "DeclaredPolicyTest",
    {
      env: { account: "111111111111", region: "us-east-2" },
      hostedZoneId: "Z0000000000000000000",
      zoneName: "wizydoc.app",
      apiDomainName: "api.wizydoc.app",
      frontendUrl: "https://app.wizydoc.app",
      emailFrom: "WizyDoc <no-reply@wizydoc.app>",
      termsAcceptanceRequired: false,
    },
  );
  const [routeFunction] = Object.entries(
    Template.fromStack(stack).findResources("AWS::Lambda::Function"),
  )
    .filter(([logicalId]) => logicalId.startsWith(functionName))
    .map(([, resource]) => resource);
  return JSON.parse(
    routeFunction.Properties.Environment.Variables.ROUTE_POLICY,
  );
};

export class InMemoryAccountOwners implements IAccountOwners {
  readonly owners = new Map<string, string>();

  async findOwnerUserId(accountId: string): Promise<string | undefined> {
    return this.owners.get(accountId);
  }
}

export class InMemorySubscriptions implements ISubscriptions {
  readonly subscriptions = new Map<string, Subscription>();
  failOnWrite = false;

  async createIfAbsent(subscription: Subscription): Promise<boolean> {
    if (this.failOnWrite) throw new Error("DynamoDB no disponible");
    if (this.subscriptions.has(subscription.accountId)) return false;
    this.subscriptions.set(subscription.accountId, subscription);
    return true;
  }

  async findPlan(accountId: string): Promise<Plan | undefined> {
    return this.subscriptions.get(accountId)?.plan;
  }
}

// Reproduce la transacción con su registro del pedido: el mismo pedido no
// vuelve a crear nada y su respuesta queda guardada.
export class InMemoryOrganizations
  implements IOrganizations, IIdempotentResponses
{
  readonly created: OwnerOrganization[] = [];
  readonly createdEmpty: AccountOrganization[] = [];
  readonly responses = new Map<string, Record<string, string>>();
  // Los nombres tomados, por cuenta y normalizados, como el ítem ORG_NAME.
  readonly takenNames = new Set<string>();
  inFlight = false;
  failOnWrite = false;

  private nameKey({ accountId, name }: { accountId: string; name: string }) {
    return `${accountId}#${normalizeOrganizationName(name)}`;
  }

  async createOwnerOrganization(
    ownerOrganization: OwnerOrganization,
    { key }: { key: string; now: Date },
  ): Promise<CreateOrganizationOutcome> {
    if (this.failOnWrite) throw new Error("DynamoDB no disponible");
    if (this.inFlight) return "in-flight";
    // Como la transacción: la idempotencia se revisa antes que el nombre.
    if (this.responses.has(key)) return "repeated";
    const name = this.nameKey(ownerOrganization.organization);
    if (this.takenNames.has(name)) return "name-taken";
    this.takenNames.add(name);
    this.responses.set(key, {
      organizationId: ownerOrganization.organization.id,
      clinicId: ownerOrganization.clinic.id,
    });
    this.created.push(ownerOrganization);
    return "created";
  }

  async createAccountOrganization(
    accountOrganization: AccountOrganization,
  ): Promise<CreateAccountOrganizationOutcome> {
    if (this.failOnWrite) throw new Error("DynamoDB no disponible");
    const name = this.nameKey(accountOrganization.organization);
    if (this.takenNames.has(name)) return "name-taken";
    this.takenNames.add(name);
    this.createdEmpty.push(accountOrganization);
    return "created";
  }

  async findResponse(key: string): Promise<Record<string, string> | undefined> {
    return this.responses.get(key);
  }
}

export class InMemoryOrganizationDirectory implements IOrganizationDirectory {
  readonly organizations = new Map<string, OrganizationWithClinics>();
  readonly requested: string[][] = [];
  // Las cuentas que ya tienen alguna organización.
  readonly accountsWithOrganizations = new Set<string>();
  // Sedes recién creadas que el índice de su organización todavía no devuelve.
  readonly notYetIndexedClinics = new Set<string>();
  failOnRead = false;

  async findClinics(clinicIds: string[]): Promise<ClinicInOrganization[]> {
    if (this.failOnRead) throw new Error("DynamoDB no disponible");
    return [...this.organizations.values()].flatMap(({ id, clinics }) =>
      clinics
        .filter((clinic) => clinicIds.includes(clinic.id))
        .map((clinic) => ({ ...clinic, organizationId: id })),
    );
  }

  async findOrganizationNames(
    organizationIds: string[],
  ): Promise<OrganizationName[]> {
    if (this.failOnRead) throw new Error("DynamoDB no disponible");
    return organizationIds.flatMap((id) => {
      const organization = this.organizations.get(id);
      return organization ? [{ id, name: organization.name }] : [];
    });
  }

  async hasOrganizations(accountId: string): Promise<boolean> {
    return this.accountsWithOrganizations.has(accountId);
  }

  // Quienes tienen membership directa `DOCTOR`, por sede.
  readonly directDoctors = new Map<string, string[]>();

  async findClinicIds(organizationId: string): Promise<string[]> {
    if (this.failOnRead) throw new Error("DynamoDB no disponible");
    return (this.organizations.get(organizationId)?.clinics ?? []).map(
      ({ id }) => id,
    );
  }

  async findDirectDoctorIds(clinicId: string): Promise<string[]> {
    if (this.failOnRead) throw new Error("DynamoDB no disponible");
    return this.directDoctors.get(clinicId) ?? [];
  }

  async findWithClinics(
    organizationIds: string[],
  ): Promise<OrganizationWithClinics[]> {
    if (this.failOnRead) throw new Error("DynamoDB no disponible");
    this.requested.push(organizationIds);
    return organizationIds.flatMap((id) => {
      const organization = this.organizations.get(id);
      if (!organization) return [];
      const clinics = organization.clinics.filter(
        ({ id: clinicId }) => !this.notYetIndexedClinics.has(clinicId),
      );
      return [{ ...organization, clinics }];
    });
  }
}

export class InMemoryClinicSchedules implements IClinicSchedules {
  // Quienes tienen horario, por sede.
  readonly scheduled = new Map<string, string[]>();

  async findScheduledUserIds(clinicId: string): Promise<string[]> {
    return this.scheduled.get(clinicId) ?? [];
  }
}

export class InMemorySchedules implements ISchedules {
  readonly schedules = new Map<string, Schedule>();
  failOnWrite = false;

  async save(schedule: Schedule): Promise<void> {
    if (this.failOnWrite) throw new Error("DynamoDB no disponible");
    this.schedules.set(`${schedule.userId}#${schedule.clinicId}`, schedule);
  }

  async findWeeklySchedule(
    userId: string,
    clinicId: string,
  ): Promise<WeeklyScheduleVO | undefined> {
    return this.schedules.get(`${userId}#${clinicId}`)?.weeklySchedule;
  }
}

// Reproduce la transacción de reservar: el horario, el documento y el mes de
// la cuenta, con sus condiciones.
export class InMemoryAppointments implements IAppointments {
  readonly appointments: Appointment[] = [];
  readonly patients = new Map<string, Patient>();
  readonly documents = new Map<string, string>();
  readonly takenSlots = new Set<string>();
  readonly bookingsByMonth = new Map<string, number>();
  // Choques con otra reserva simultánea que quedan por devolver.
  pendingConflicts = 0;

  private documentKey(accountId: string, { type, number }: PatientDocument) {
    return `${accountId}#${type}#${number}`;
  }

  // Una copia, como lo que devuelve DynamoDB: cambiar la guardada después no
  // cambia la que se leyó.
  async findById(appointmentId: string) {
    const found = this.appointments.find(({ id }) => id === appointmentId);
    return found && structuredClone(found);
  }

  async cancel({ appointment, reason, cancelledAt }: Cancellation) {
    const stored = this.appointments.find(({ id }) => id === appointment.id);
    if (
      !stored ||
      !["PENDING", "CONFIRMED"].includes(stored.status) ||
      stored.wall.date !== appointment.wall.date ||
      stored.wall.time !== appointment.wall.time
    ) {
      return "changed" as const;
    }
    stored.status = "CANCELLED";
    stored.cancellationReason = reason;
    stored.cancelledAt = cancelledAt;
    this.takenSlots.delete(
      `${stored.clinicId}#${stored.doctorUserId}#${stored.wall.date}T${stored.wall.time}`,
    );
    return "cancelled" as const;
  }

  async reschedule({ appointment, wall }: Reschedule) {
    const stored = this.appointments.find(({ id }) => id === appointment.id);
    const slotOf = (date: string, time: string) =>
      `${appointment.clinicId}#${appointment.doctorUserId}#${date}T${time}`;
    // En el orden del repositorio: primero si la cita cambió.
    if (
      !stored ||
      !["PENDING", "CONFIRMED"].includes(stored.status) ||
      stored.wall.date !== appointment.wall.date ||
      stored.wall.time !== appointment.wall.time ||
      stored.rescheduleCount >= MAX_RESCHEDULES
    ) {
      return "changed" as const;
    }
    if (this.takenSlots.has(slotOf(wall.date, wall.time))) {
      return "slot-taken" as const;
    }
    this.takenSlots.delete(slotOf(stored.wall.date, stored.wall.time));
    this.takenSlots.add(slotOf(wall.date, wall.time));
    stored.wall = wall;
    stored.scheduledAt = wallTimeToInstant(wall);
    stored.rescheduleCount += 1;
    return "rescheduled" as const;
  }

  async findPatientId(
    accountId: string,
    document: PatientDocument,
  ): Promise<string | undefined> {
    return this.documents.get(this.documentKey(accountId, document));
  }

  async countBookings(accountId: string, month: string): Promise<number> {
    return this.bookingsByMonth.get(`${accountId}#${month}`) ?? 0;
  }

  async findBlockingWallTimes(
    clinicId: string,
    doctorUserId: string,
    from: Date,
    to: Date,
  ): Promise<WallTime[]> {
    return this.appointments
      .filter(
        (appointment) =>
          appointment.clinicId === clinicId &&
          appointment.doctorUserId === doctorUserId &&
          BLOCKING_STATUSES.includes(appointment.status) &&
          appointment.scheduledAt >= from &&
          appointment.scheduledAt < to,
      )
      .map(({ wall }) => wall);
  }

  async book({
    appointment,
    document,
    newPatient,
    monthlyCap,
  }: Booking): Promise<BookingOutcome> {
    if (this.pendingConflicts > 0) {
      this.pendingConflicts -= 1;
      return "conflict";
    }
    const monthKey = `${appointment.accountId}#${appointment.bookingMonth}`;
    const booked = this.bookingsByMonth.get(monthKey) ?? 0;
    // Como la condición de DynamoDB, también con tope 0.
    if (monthlyCap !== null && booked >= monthlyCap) return "cap-reached";
    const slotKey = `${appointment.clinicId}#${appointment.doctorUserId}#${appointment.wall.date}T${appointment.wall.time}`;
    if (this.takenSlots.has(slotKey)) return "slot-taken";

    if (newPatient) {
      this.patients.set(newPatient.id, newPatient);
      this.documents.set(
        this.documentKey(newPatient.accountId, document),
        newPatient.id,
      );
    }
    this.takenSlots.add(slotKey);
    this.bookingsByMonth.set(monthKey, booked + 1);
    this.appointments.push(appointment);
    return "booked";
  }

  // Por `<cuenta>#<mes>#<aviso>`: los topes para los que ya salió.
  readonly capNoticesSent = new Map<string, Set<number>>();

  async findMonthUsage(accountId: string, month: string): Promise<MonthUsage> {
    const sent = (kind: CapNoticeKind) => [
      ...(this.capNoticesSent.get(`${accountId}#${month}#${kind}`) ?? []),
    ];
    return {
      count: this.bookingsByMonth.get(`${accountId}#${month}`) ?? 0,
      warningSentForCaps: sent("warning"),
      capReachedSentForCaps: sent("reached"),
    };
  }

  async markCapNoticeSent(
    accountId: string,
    month: string,
    kind: CapNoticeKind,
    cap: number,
  ): Promise<boolean> {
    if (!this.bookingsByMonth.has(`${accountId}#${month}`)) return false;
    const key = `${accountId}#${month}#${kind}`;
    const sent = this.capNoticesSent.get(key) ?? new Set<number>();
    if (sent.has(cap)) return false;
    this.capNoticesSent.set(key, sent.add(cap));
    return true;
  }
}

export class InMemoryOwnerContacts implements IOwnerContacts {
  readonly owners = new Map<string, OwnerContact>();

  async findOwner(accountId: string) {
    return this.owners.get(accountId);
  }

  readonly users = new Map<string, OwnerContact>();

  async findUser(userId: string) {
    return this.users.get(userId);
  }
}

export class InMemoryBookingDirectory implements IBookingDirectory {
  readonly clinics = new Map<string, BookingClinic>();
  // Por sede: las memberships directas `DOCTOR`.
  readonly doctorMemberships = new Map<string, ClinicDoctorMembership[]>();
  // Por `<sede>#<usuario>`.
  readonly schedules = new Map<string, ScheduleBlock[]>();
  readonly names = new Map<string, DoctorName>();
  failOnRead = false;

  private check() {
    if (this.failOnRead) throw new Error("DynamoDB no disponible");
  }

  async findClinic(clinicId: string) {
    this.check();
    return this.clinics.get(clinicId);
  }

  async findDoctorMemberships(clinicId: string) {
    this.check();
    return this.doctorMemberships.get(clinicId) ?? [];
  }

  async findDoctorMembership(clinicId: string, userId: string) {
    this.check();
    return this.doctorMemberships
      .get(clinicId)
      ?.find((membership) => membership.userId === userId);
  }

  async findScheduledUserIds(clinicId: string) {
    this.check();
    return [...this.schedules.keys()]
      .filter((key) => key.startsWith(`${clinicId}#`))
      .map((key) => key.slice(clinicId.length + 1));
  }

  async findSchedule(clinicId: string, userId: string) {
    this.check();
    return this.schedules.get(`${clinicId}#${userId}`);
  }

  async findDoctorName(userId: string) {
    this.check();
    return this.names.get(userId);
  }
}

// Las citas de un día de la sede como las da GSI1: por sede, en [desde, hasta)
// y ordenadas por su instante.
export class InMemoryClinicDay implements IClinicDay {
  readonly appointments: (ClinicDayAppointment & { clinicId: string })[] = [];
  readonly patients = new Map<string, ClinicDayPatient>();
  // Por sede: las memberships directas, de cualquier rol.
  readonly members = new Map<string, number>();
  readonly reads: string[] = [];

  async findAppointments(clinicId: string, from: Date, to: Date) {
    this.reads.push(`appointments ${clinicId}`);
    return this.appointments
      .filter(
        (appointment) =>
          appointment.clinicId === clinicId &&
          appointment.scheduledAt >= from &&
          appointment.scheduledAt < to,
      )
      .sort((a, b) => a.scheduledAt.getTime() - b.scheduledAt.getTime())
      .map(({ clinicId: _clinicId, ...appointment }) => appointment);
  }

  async findPatient(patientId: string) {
    this.reads.push(`patient ${patientId}`);
    return this.patients.get(patientId);
  }

  async countMembers(clinicId: string) {
    this.reads.push(`members ${clinicId}`);
    return this.members.get(clinicId) ?? 0;
  }
}

export class InMemoryAccountPlans implements IAccountPlans {
  readonly plans = new Map<string, AccountPlan>();

  async findPlan(accountId: string) {
    return this.plans.get(accountId);
  }
}

export class InMemoryAppointmentEmails implements IAppointmentEmails {
  readonly sent: AppointmentConfirmation[] = [];
  failOnSend = false;

  async sendConfirmation(confirmation: AppointmentConfirmation) {
    if (this.failOnSend) throw new Error("SES no disponible");
    this.sent.push(confirmation);
  }

  readonly capNotices: MonthlyCapNotice[] = [];
  failOnCapNotice = false;

  async sendMonthlyCapNotice(notice: MonthlyCapNotice) {
    if (this.failOnCapNotice) throw new Error("SES no disponible");
    this.capNotices.push(notice);
  }
}

export class InMemoryMissedBookings implements IMissedBookings {
  readonly recorded: {
    accountId: string;
    clinicId: string;
    at: Date;
    visitorId: string;
  }[] = [];
  failOnRecord = false;

  private sameDay(accountId: string, clinicId: string, at: Date) {
    return this.recorded.filter(
      (missed) =>
        missed.accountId === accountId &&
        missed.clinicId === clinicId &&
        toWallTime(missed.at).date === toWallTime(at).date,
    );
  }

  async countForClinicOn(accountId: string, clinicId: string, at: Date) {
    return this.sameDay(accountId, clinicId, at).length;
  }

  async countForAccountIn(accountId: string, month: string) {
    return this.recorded.filter(
      (missed) =>
        missed.accountId === accountId && clinicMonthOf(missed.at) === month,
    ).length;
  }

  async record({
    accountId,
    clinicId,
    at,
    visitorId,
  }: {
    accountId: string;
    clinicId: string;
    at: Date;
    visitorId: string;
  }): Promise<MissedBookingOutcome> {
    if (this.failOnRecord) throw new Error("DynamoDB no disponible");
    if (
      this.sameDay(accountId, clinicId, at).some(
        (missed) => missed.visitorId === visitorId,
      )
    ) {
      return "already-counted";
    }
    this.recorded.push({ accountId, clinicId, at, visitorId });
    return "recorded";
  }
}

export class InMemoryDoctorSpecialties implements IDoctorSpecialties {
  // Por `<usuario>#<sede>`: las especialidades de su membership `DOCTOR`.
  readonly byDoctor = new Map<string, string[]>();

  async find(userId: string, clinicId: string) {
    return this.byDoctor.get(`${userId}#${clinicId}`);
  }

  async replace(userId: string, clinicId: string, specialties: string[]) {
    const key = `${userId}#${clinicId}`;
    if (!this.byDoctor.has(key)) return false;
    this.byDoctor.set(key, specialties);
    return true;
  }
}
