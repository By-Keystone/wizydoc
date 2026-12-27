import {
  AdminCreateUserCommand,
  AdminDeleteUserCommand,
  AdminGetUserCommand,
  type CognitoIdentityProviderClient,
  UserNotFoundException,
  UsernameExistsException,
} from "@aws-sdk/client-cognito-identity-provider";
import type { IInviteeIdentities } from "../../../application/ports/invitee-identities.port";

export class CognitoInviteeIdentities implements IInviteeIdentities {
  constructor(
    private readonly cognitoClient: CognitoIdentityProviderClient,
    private readonly userPoolId: string,
  ) {}

  async createWithoutPassword(email: string): Promise<string | undefined> {
    try {
      const { User } = await this.cognitoClient.send(
        new AdminCreateUserCommand({
          UserPoolId: this.userPoolId,
          // El correo como nombre de usuario, como el registro: así Cognito no
          // deja dos usuarios con el mismo correo.
          Username: email,
          // Lo escribió quien invita, y la persona lo confirma al abrir el
          // link que le llega ahí.
          UserAttributes: [
            { Name: "email", Value: email },
            { Name: "email_verified", Value: "true" },
          ],
          // Cognito no manda correos: el de la invitación es nuestro.
          MessageAction: "SUPPRESS",
        }),
      );
      const cognitoSub = User?.Attributes?.find(
        (attribute) => attribute.Name === "sub",
      )?.Value;
      if (!cognitoSub) {
        throw new Error("Cognito no devolvió el sub del usuario creado.");
      }
      return cognitoSub;
    } catch (error) {
      if (error instanceof UsernameExistsException) return undefined;
      throw error;
    }
  }

  async delete(cognitoSub: string): Promise<void> {
    await this.cognitoClient.send(
      new AdminDeleteUserCommand({
        UserPoolId: this.userPoolId,
        Username: cognitoSub,
      }),
    );
  }

  async deleteStaleInvitee(
    email: string,
    createdBefore: Date,
  ): Promise<boolean> {
    try {
      const user = await this.cognitoClient.send(
        new AdminGetUserCommand({
          UserPoolId: this.userPoolId,
          Username: email,
        }),
      );
      // Sólo el de un invitado, que nunca tuvo contraseña: el del registro
      // nace con la suya y queda `CONFIRMED`.
      const isStaleInvitee =
        user.UserStatus === "FORCE_CHANGE_PASSWORD" &&
        (user.UserCreateDate ?? new Date()) < createdBefore;
      if (!isStaleInvitee || !user.Username) return false;
      // Por el usuario que se leyó, no por el correo: si otro pedido ya lo
      // reemplazó, no se borra el nuevo (Cognito responde que no existe).
      await this.cognitoClient.send(
        new AdminDeleteUserCommand({
          UserPoolId: this.userPoolId,
          Username: user.Username,
        }),
      );
      return true;
    } catch (error) {
      if (error instanceof UserNotFoundException) return false;
      throw error;
    }
  }
}
