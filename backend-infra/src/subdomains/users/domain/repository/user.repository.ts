import type { ULID } from "ulid";
import type { Account } from "../account.entity";
import type { TermsAcceptance } from "../terms-acceptance.entity";
import type { User } from "../user.entity";
import type { EmailVO } from "../value-objects/email.vo";
import type { PersonNameVO } from "../value-objects/person-name.vo";

export interface VerificationToCommit {
  email: EmailVO;
  tokenHash: string;
}

/** A quién se le manda el enlace de recuperación (docs/spec/password-reset). */
export interface PasswordResetRecipient {
  id: ULID;
  givenName: PersonNameVO | undefined;
}

export interface IUserRepository {
  existsByEmail(email: EmailVO): Promise<boolean>;
  findPasswordResetRecipient(
    email: EmailVO,
  ): Promise<PasswordResetRecipient | undefined>;
  /** El `sub` de Cognito del usuario, o `undefined` si no existe. */
  findCognitoSub(userId: ULID): Promise<string | undefined>;
  isConfirmed(cognitoSub: string): Promise<boolean>;
  createConfirmed(
    user: User,
    account: Account,
    verification: VerificationToCommit,
    termsAcceptance?: TermsAcceptance,
  ): Promise<boolean>;
}
