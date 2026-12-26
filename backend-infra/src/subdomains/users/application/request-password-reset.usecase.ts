import { z } from "zod";
import { INVALID_REQUEST } from "../../../http/messages";
import { createPasswordReset } from "../domain/password-reset.entity";
import type { IPasswordResetRepository } from "../domain/repository/password-reset.repository";
import type { IUserRepository } from "../domain/repository/user.repository";
import { emailSchema } from "../domain/value-objects/email.vo";
import type { IPasswordResetEmails } from "./ports/password-reset-emails.port";

export const requestPasswordResetInputSchema = z.object(
  { email: emailSchema },
  { error: INVALID_REQUEST },
);

export type RequestPasswordResetInput = z.output<
  typeof requestPasswordResetInputSchema
>;

/** Manda el enlace para crear una contraseña nueva (docs/spec/password-reset). */
export class RequestPasswordResetUseCase {
  constructor(
    private readonly users: Pick<IUserRepository, "findPasswordResetRecipient">,
    private readonly resets: Pick<
      IPasswordResetRepository,
      "saveUnlessRequestedRecently"
    >,
    private readonly emails: IPasswordResetEmails,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async execute({ email }: RequestPasswordResetInput): Promise<void> {
    // Sin cuenta no se manda nada. La respuesta es la misma, y el handler
    // iguala el tiempo de los dos casos.
    const recipient = await this.users.findPasswordResetRecipient(email);
    if (!recipient) return;

    const reset = createPasswordReset(recipient.id, this.now());
    // Pedido hace menos de un minuto: la misma respuesta, sin otro correo, y
    // el enlace que ya está en la bandeja sigue sirviendo.
    if (!(await this.resets.saveUnlessRequestedRecently(reset))) return;
    await this.emails.sendPasswordReset({
      email,
      givenName: recipient.givenName,
      token: reset.token,
    });
  }
}
