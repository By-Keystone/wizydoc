// El usuario de Cognito de una persona invitada: se crea al invitar, con el
// correo como nombre de usuario y sin contraseña, para que Cognito garantice
// un usuario por correo (docs/spec/user-invitations, «El usuario invitado»).
export interface IInviteeIdentities {
  /**
   * El `sub` del usuario nuevo, o `undefined` si el correo ya tiene uno. El
   * correo llega recortado y en minúsculas, como en `USER_EMAIL#<correo>`.
   */
  createWithoutPassword(email: string): Promise<string | undefined>;
  /** Borra un usuario que no llegó a guardarse en la tabla. */
  delete(cognitoSub: string): Promise<void>;
  /**
   * Borra el usuario de ese correo si es uno de invitado (sin contraseña)
   * creado antes de `createdBefore`: uno que quedó suelto porque el pedido que
   * lo creó falló antes de guardarlo. `true` si lo borró.
   */
  deleteStaleInvitee(email: string, createdBefore: Date): Promise<boolean>;
}
