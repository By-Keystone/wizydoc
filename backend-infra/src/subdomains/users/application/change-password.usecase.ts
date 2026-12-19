import { z } from "zod";
import type { SessionUser } from "../../../authorization/domain/session-user.entity";
import { errorName } from "../../../errors";
import {
  MAXIMUM_PASSWORD_LENGTH,
  passwordSchema,
} from "../domain/value-objects/password.vo";
import type { IIdentityProvider } from "./ports/identity-provider.port";
import type { ISessionProvider, Session } from "./ports/session-provider.port";

const MISSING_CURRENT_PASSWORD = "Escribe tu contraseña actual.";
const CURRENT_PASSWORD_TOO_LONG = `La contraseña puede tener hasta ${MAXIMUM_PASSWORD_LENGTH} caracteres`;

export const changePasswordInputSchema = z.object({
  currentPassword: z
    .string({ error: MISSING_CURRENT_PASSWORD })
    .min(1, { error: MISSING_CURRENT_PASSWORD })
    .max(MAXIMUM_PASSWORD_LENGTH, { error: CURRENT_PASSWORD_TOO_LONG }),
  // Las reglas del registro (docs/spec/change-password/spec.md).
  newPassword: passwordSchema,
});

export type ChangePasswordInput = z.output<typeof changePasswordInputSchema>;

export type ChangePasswordOutcome =
  | { kind: "changed"; session: Session }
  | { kind: "wrong-current-password" }
  | { kind: "locked-out" }
  /** La nueva quedó guardada, pero no se cerraron las otras sesiones. */
  | { kind: "changed-without-sign-out" };

/** Cambia la contraseña del usuario de la sesión, desde «Mi perfil». */
export class ChangePasswordUseCase {
  constructor(
    private readonly sessions: Pick<
      ISessionProvider,
      "checkPassword" | "start"
    >,
    private readonly identity: Pick<
      IIdentityProvider,
      "setPassword" | "signOutEverywhere"
    >,
  ) {}

  async execute(
    user: Pick<SessionUser, "cognitoSub">,
    { currentPassword, newPassword }: ChangePasswordInput,
  ): Promise<ChangePasswordOutcome> {
    const { cognitoSub } = user;
    if (!cognitoSub) throw new Error("La sesión no trae el sub de Cognito");

    const check = await this.sessions.checkPassword({
      cognitoSub,
      password: currentPassword,
    });
    if (check === "rejected") return { kind: "wrong-current-password" };
    if (check === "locked-out") return { kind: "locked-out" };

    await this.identity.setPassword(cognitoSub, newPassword);
    // La nueva ya está guardada: un fallo desde aquí no la deshace, y la
    // respuesta lo tiene que decir. Se registra sólo el nombre del error y el
    // paso, nunca la entrada.
    try {
      await this.identity.signOutEverywhere(cognitoSub);
    } catch (error) {
      console.error(
        "[change-password] no se cerraron las sesiones:",
        errorName(error),
      );
      return { kind: "changed-without-sign-out" };
    }
    try {
      const session = await this.sessions.start({
        cognitoSub,
        password: newPassword,
      });
      return { kind: "changed", session };
    } catch (error) {
      // Las sesiones sí se cerraron, también la de este dispositivo. La spec
      // usa el mismo mensaje para los dos pasos: en ambos, lo que la persona
      // tiene que hacer es iniciar sesión de nuevo.
      console.error(
        "[change-password] no se abrió la sesión nueva:",
        errorName(error),
      );
      return { kind: "changed-without-sign-out" };
    }
  }
}
