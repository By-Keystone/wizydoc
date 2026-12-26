import {
  AdminCreateUserCommand,
  AdminDeleteUserCommand,
  type CognitoIdentityProviderClient,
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
}
