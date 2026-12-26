// Las claves de la tabla única y de sus índices: el catálogo de sus patrones
// de acceso. Viven aquí, en la raíz de src/, porque las comparten quien escribe
// un ítem y quien lo lee desde otro subdominio: si cada uno las armara por su
// cuenta, cambiar una clave exigiría encontrar todas las copias. Los atributos
// de cada ítem no están aquí: los declara el subdominio que lo escribe, y quien
// lo lee declara sólo los que usa (AGENTS.md, «Estructura»).

/** `SK`, `GSI1SK` o `GSI2SK` de un ítem que no ordena nada en esa clave. */
export const NO_SORT_KEY = "!";
export type NoSortKey = typeof NO_SORT_KEY;

// El usuario: lo escribe `users` y lo lee también `authorization`.

export type UserPk = `USER#${string}`;
export const userPk = (userId: string): UserPk => `USER#${userId}`;

/** GSI1: el usuario por su correo, para saber si el correo ya está en uso. */
export type UserEmailGsi1Pk = `USER_EMAIL#${string}`;
export const userEmailGsi1Pk = (email: string): UserEmailGsi1Pk =>
  `USER_EMAIL#${email}`;

/** GSI2: el usuario por el `sub` de Cognito, para leer la sesión. */
export type UserCognitoGsi2Pk = `COGNITO#${string}`;
export const userCognitoGsi2Pk = (cognitoSub: string): UserCognitoGsi2Pk =>
  `COGNITO#${cognitoSub}`;

// En la partición del usuario (`USER#<id>`), junto al ítem del usuario: la
// sesión los lee en una sola consulta.

export type TermsAcceptanceSk = `TERMS_ACCEPTANCE#${string}`;
export const termsAcceptanceSk = (acceptedAt: Date): TermsAcceptanceSk =>
  `TERMS_ACCEPTANCE#${acceptedAt.toISOString()}`;

/** La membership del usuario sobre una organización o una sede. */
export type MembershipSk = `MEMBERSHIP#${string}`;
export const membershipSk = (resourceId: string): MembershipSk =>
  `MEMBERSHIP#${resourceId}`;

// La cuenta: la crea `users` al confirmar el registro. Su plan lo escribe
// `accounts`, en la misma partición.

export type AccountPk = `ACCOUNT#${string}`;
export const accountPk = (accountId: string): AccountPk =>
  `ACCOUNT#${accountId}`;

/** El plan de la cuenta, en la partición de la cuenta. */
export const SUBSCRIPTION_SK = "SUBSCRIPTION";
export type SubscriptionSk = typeof SUBSCRIPTION_SK;

/** GSI1: las cuentas de un plan, para asignar planes a mano en la beta. */
export type SubscriptionPlanGsi1Pk = `PLAN#${string}`;
export const subscriptionPlanGsi1Pk = (plan: string): SubscriptionPlanGsi1Pk =>
  `PLAN#${plan}`;

// La organización y sus sedes: las escribe `organizations`. `authorization`
// lee la sede para heredar el rol de su organización.

export type OrganizationPk = `ORG#${string}`;
export const organizationPk = (organizationId: string): OrganizationPk =>
  `ORG#${organizationId}`;

/**
 * El nombre de una organización en su cuenta, ya normalizado
 * (`normalizeOrganizationName`): que exista impide crear otra con el mismo
 * nombre en la cuenta. Tiene su propia partición, y no la de la cuenta, para que
 * IAM pueda limitar a `ORG_NAME#*` a quien la escribe sin darle la partición
 * donde viven la cuenta y su plan.
 */
export type OrganizationNamePk = `ORG_NAME#${string}#${string}`;
export const organizationNamePk = (
  accountId: string,
  normalizedName: string,
): OrganizationNamePk => `ORG_NAME#${accountId}#${normalizedName}`;

export type ClinicPk = `CLINIC#${string}`;
export const clinicPk = (clinicId: string): ClinicPk => `CLINIC#${clinicId}`;

/**
 * GSI1 de una membership: los miembros de una organización o de una sede
 * (`GSI1PK` es la clave del recurso).
 */
export type MemberGsi1Sk = `MEMBER#${string}`;
export const memberGsi1Sk = (userId: string): MemberGsi1Sk =>
  `MEMBER#${userId}`;

// El horario de un médico en una sede: lo escribe `doctors`, en la partición
// del médico.

export type ScheduleSk = `SCHEDULE#${string}`;
export const scheduleSk = (clinicId: string): ScheduleSk =>
  `SCHEDULE#${clinicId}`;

/** GSI1 de un horario: los horarios de una sede (`GSI1PK` es la sede). */
export type ScheduleGsi1Sk = `SCHEDULE#${string}`;
export const scheduleGsi1Sk = (userId: string): ScheduleGsi1Sk =>
  `SCHEDULE#${userId}`;

// La cita y la ficha del paciente: las escribe `appointments`
// (docs/spec/appointments-model).

export type AppointmentPk = `APPOINTMENT#${string}`;
export const appointmentPk = (appointmentId: string): AppointmentPk =>
  `APPOINTMENT#${appointmentId}`;

/**
 * GSI1 y GSI2 de una cita: bajo la sede (`CLINIC#<id>`) y bajo el paciente
 * (`PATIENT#<id>`), ordenadas por su instante de inicio.
 */
export type AppointmentGsiSk = `APPOINTMENT#${string}#${string}`;
export const appointmentGsiSk = (
  scheduledAt: Date,
  appointmentId: string,
): AppointmentGsiSk =>
  `APPOINTMENT#${scheduledAt.toISOString()}#${appointmentId}`;
/**
 * El límite de un rango de citas por instante, sólo para consultar: nunca se
 * escribe. Sin el `#<id>`, ordena antes que toda cita que empieza en ese
 * instante.
 */
export const appointmentGsiSkBound = (instant: Date): string =>
  `APPOINTMENT#${instant.toISOString()}`;
/**
 * El límite superior de las citas bajo una sede o un paciente, sólo para
 * consultar: `~` ordena después de los dígitos de cualquier instante ISO-8601,
 * así que queda después de toda cita y antes de `MEMBER#` y `SCHEDULE#`.
 */
export const APPOINTMENT_GSI_SK_UPPER_BOUND = "APPOINTMENT#~";

/**
 * El horario de un médico en una sede, tomado por una cita: que exista impide
 * otra cita del mismo médico a la misma hora en esa sede.
 */
export type TakenSlotPk = `SLOT#${string}#${string}#${string}T${string}`;
export const takenSlotPk = (
  clinicId: string,
  doctorUserId: string,
  wallDate: string,
  wallTime: string,
): TakenSlotPk => `SLOT#${clinicId}#${doctorUserId}#${wallDate}T${wallTime}`;

/** Las reservas de una cuenta en un mes de Lima, para su tope. */
export type AccountBookingsPk = `BOOKINGS#${string}#${string}`;
export const accountBookingsPk = (
  accountId: string,
  bookingMonth: string,
): AccountBookingsPk => `BOOKINGS#${accountId}#${bookingMonth}`;

/**
 * Las reservas perdidas de una cuenta en un mes de Lima
 * (docs/spec/booking-closed-link). Bajo la sede van dos clases de ítems: la
 * reserva perdida (`n#<día>#<ulid>`) y la marca del visitante que la dejó
 * (`v#<día>#<visitorId>`). Que la marca no se repita hace que el mismo
 * visitante cuente una vez al día. La clase va antes del día para contar las
 * de un día o de todo el mes sin filtro.
 */
export type MissedBookingsPk = `MISSED_BOOKINGS#${string}#${string}`;
export const missedBookingsPk = (
  accountId: string,
  month: string,
): MissedBookingsPk => `MISSED_BOOKINGS#${accountId}#${month}`;

/** El comienzo de las claves de las reservas perdidas de una sede en un día. */
export const missedBookingsOfClinicOnPrefix = (
  clinicId: string,
  date: string,
): `${string}#n#${string}#` => `${clinicId}#n#${date}#`;

export type MissedBookingSk = `${string}#n#${string}#${string}`;
export const missedBookingSk = (
  clinicId: string,
  date: string,
  missedBookingId: string,
): MissedBookingSk =>
  `${missedBookingsOfClinicOnPrefix(clinicId, date)}${missedBookingId}`;

export type MissedBookingVisitorSk = `${string}#v#${string}#${string}`;
export const missedBookingVisitorSk = (
  clinicId: string,
  date: string,
  visitorId: string,
): MissedBookingVisitorSk => `${clinicId}#v#${date}#${visitorId}`;

export type PatientPk = `PATIENT#${string}`;
export const patientPk = (patientId: string): PatientPk =>
  `PATIENT#${patientId}`;

/**
 * El documento de una ficha en su cuenta: que exista impide otra ficha con el
 * mismo documento. Tiene su propia partición, como el nombre de una
 * organización, para que IAM la pueda acotar.
 */
export type PatientDocumentPk =
  `PATIENT_DOCUMENT#${string}#${string}#${string}`;
export const patientDocumentPk = (
  accountId: string,
  documentType: string,
  documentNumber: string,
): PatientDocumentPk =>
  `PATIENT_DOCUMENT#${accountId}#${documentType}#${documentNumber}`;

// El pedido ya atendido: lo escribe `src/idempotency/` en la misma transacción
// que lo que el pedido crea, y vence solo con `DeleteAfter`.

export type IdempotencyPk = `IDEMPOTENCY#${string}`;
export const idempotencyPk = (key: string): IdempotencyPk =>
  `IDEMPOTENCY#${key}`;

// La invitación de una persona (docs/spec/user-invitations). Tiene dos
// escritores: `organizations` al invitar, y `users`, que la lee y la borra al
// crear la contraseña y la renueva desde «recuperar la contraseña». Una por
// persona: invitarla otra vez la renueva.

export type InvitationPk = `INVITATION#${string}`;
export const invitationPk = (userId: string): InvitationPk =>
  `INVITATION#${userId}`;

// El registro: ítems de `users` que vencen solos con `DeleteAfter`.

export type SignUpCodePk = `SIGN_UP_CODE#${string}`;
export const signUpCodePk = (email: string): SignUpCodePk =>
  `SIGN_UP_CODE#${email}`;

export type SignUpVerificationTokenPk = `SIGN_UP_VERIFICATION#${string}`;
export const signUpVerificationTokenPk = (
  tokenHash: string,
): SignUpVerificationTokenPk => `SIGN_UP_VERIFICATION#${tokenHash}`;

/**
 * El enlace pendiente para recuperar la contraseña: uno por usuario, en su
 * propia partición para que IAM la pueda acotar (docs/spec/password-reset).
 */
export type PasswordResetPk = `PASSWORD_RESET#${string}`;
export const passwordResetPk = (userId: string): PasswordResetPk =>
  `PASSWORD_RESET#${userId}`;

/** El aviso de «ya tienes cuenta», para no mandarlo dos veces seguidas. */
export type SignUpNoticePk = `SIGN_UP_NOTICE#${string}`;
export const signUpNoticePk = (email: string): SignUpNoticePk =>
  `SIGN_UP_NOTICE#${email}`;

/**
 * Los intentos por IP en una ventana de tiempo. El prefijo es el tipo de
 * límite (`EMAIL_SEND_ATTEMPTS`…), y la `SK`, el inicio de la ventana.
 */
export const ipRateLimitKey = (
  limitItemType: string,
  subject: string,
  windowStart: number,
): { PK: string; SK: string } => ({
  PK: `${limitItemType}#${subject}`,
  SK: String(windowStart),
});
