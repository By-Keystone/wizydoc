export interface InvitationEmail {
  email: string;
  /** Nombre y apellido de quien recibe la invitación. */
  fullName: string;
  /** La sede u organización a la que se la invita. */
  resourceName: string;
  token: string;
}

export interface IInvitationEmails {
  sendInvitation(email: InvitationEmail): Promise<void>;
}
