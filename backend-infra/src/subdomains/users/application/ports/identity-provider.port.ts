import type { EmailVO } from "../../domain/value-objects/email.vo";

export interface CreateUserIfAbsentInput {
  email: EmailVO;
  password: string;
}

export interface IIdentityProvider {
  createUserIfAbsent(
    input: CreateUserIfAbsentInput,
  ): Promise<string | undefined>;
  deleteUser(cognitoSub: string): Promise<void>;
  /** Reemplaza la contraseña, como definitiva. */
  setPassword(cognitoSub: string, password: string): Promise<void>;
  /** Ningún refresh token emitido hasta ahora se renueva más. */
  signOutEverywhere(cognitoSub: string): Promise<void>;
}
