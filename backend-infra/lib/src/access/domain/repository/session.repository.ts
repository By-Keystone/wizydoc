import type { Membership } from "../membership.entity";
import type { SessionUser } from "../session-user.entity";

export interface UserWithMemberships {
  user: SessionUser;
  memberships: Membership[];
}

export interface ISessionRepository {
  findByCognitoSubWithMemberships(
    cognitoSub: string,
  ): Promise<UserWithMemberships | undefined>;
}
