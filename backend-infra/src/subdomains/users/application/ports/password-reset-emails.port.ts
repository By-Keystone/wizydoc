import type { PersonNameVO } from "../../domain/value-objects/person-name.vo";
import type { EmailVO } from "../../domain/value-objects/email.vo";

export interface PasswordResetEmail {
  email: EmailVO;
  /** `undefined` si todavía no terminó el onboarding: el correo saluda sin nombre. */
  givenName: PersonNameVO | undefined;
  token: string;
}

export interface IPasswordResetEmails {
  sendPasswordReset(email: PasswordResetEmail): Promise<void>;
}
