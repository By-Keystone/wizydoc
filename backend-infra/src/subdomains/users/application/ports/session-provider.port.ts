import type { EmailVO } from "../../domain/value-objects/email.vo";

export interface StartSessionInput {
  cognitoSub: string;
  password: string;
}

export interface SignInCredentials {
  email: EmailVO;
  password: string;
}

export interface Session {
  idToken: string;
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
}

export type RefreshedSession = Omit<Session, "refreshToken">;

export type SignInAttempt =
  | { kind: "accepted"; cognitoSub: string; session: Session }
  | { kind: "rejected" }
  | { kind: "locked-out" };

export type PasswordCheck = "accepted" | "rejected" | "locked-out";

export interface ISessionProvider {
  start(input: StartSessionInput): Promise<Session>;
  signIn(credentials: SignInCredentials): Promise<SignInAttempt>;
  /** Si la contraseña es la del usuario, sin entregar tokens a nadie. */
  checkPassword(input: StartSessionInput): Promise<PasswordCheck>;
  refresh(refreshToken: string): Promise<RefreshedSession | undefined>;
  revoke(refreshToken: string): Promise<void>;
}
