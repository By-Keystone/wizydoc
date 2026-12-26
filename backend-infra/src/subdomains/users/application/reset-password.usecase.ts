import { z } from "zod";
import { INVALID_REQUEST } from "../../../http/messages";
import { readPasswordResetToken } from "../domain/password-reset.entity";
import type { IPasswordResetRepository } from "../domain/repository/password-reset.repository";
import type { IUserRepository } from "../domain/repository/user.repository";
import { passwordSchema } from "../domain/value-objects/password.vo";
import type { IIdentityProvider } from "./ports/identity-provider.port";

export const resetPasswordInputSchema = z.object(
  {
    // El token se mira en el caso de uso: uno roto es «el enlace ya no sirve»,
    // no un error de la entrada.
    token: z.string({ error: INVALID_REQUEST }).max(512, {
      error: INVALID_REQUEST,
    }),
    newPassword: passwordSchema,
  },
  { error: INVALID_REQUEST },
);

export type ResetPasswordInput = z.output<typeof resetPasswordInputSchema>;

export type ResetPasswordOutcome =
  | "changed"
  | "invalid-token"
  /** La contraseña nueva quedó guardada, pero las otras sesiones no se cerraron. */
  | "changed-without-sign-out";

/** Guarda la contraseña nueva del enlace y cierra todas las sesiones. */
export class ResetPasswordUseCase {
  constructor(
    private readonly resets: Pick<IPasswordResetRepository, "consume">,
    private readonly users: Pick<IUserRepository, "findCognitoSub">,
    private readonly identity: Pick<
      IIdentityProvider,
      "setPassword" | "signOutEverywhere"
    >,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async execute({
    token,
    newPassword,
  }: ResetPasswordInput): Promise<ResetPasswordOutcome> {
    const read = readPasswordResetToken(token);
    if (!read) return "invalid-token";

    // Se gasta antes de guardar: así el mismo enlace no sirve dos veces. Si
    // después falla Cognito, la persona pide otro.
    if (
      !(await this.resets.consume(read.userId, read.secretHash, this.now()))
    ) {
      return "invalid-token";
    }
    const cognitoSub = await this.users.findCognitoSub(read.userId);
    if (!cognitoSub) throw new Error("El usuario del enlace no tiene sub");

    await this.identity.setPassword(cognitoSub, newPassword);
    // Quien pide el enlace suele sospechar que alguien más entró: se cierran
    // todas las sesiones, también la del intruso. Se reintenta una vez, y si
    // aun así falla la respuesta lo dice: la contraseña ya cambió.
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        await this.identity.signOutEverywhere(cognitoSub);
        return "changed";
      } catch {
        // El segundo fallo se informa abajo, sin el error: puede no tener nada
        // útil y se registra el resultado.
      }
    }
    return "changed-without-sign-out";
  }
}
