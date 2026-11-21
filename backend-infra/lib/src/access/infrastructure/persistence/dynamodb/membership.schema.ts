import type { ULID } from "ulid";
import type {
  MembershipResourceType,
  MembershipRole,
} from "../../../domain/membership.entity";

// Sólo lo que la sesión lee de la membership, en la partición `USER#<id>` con
// `SK MEMBERSHIP#<resourceId>`. El ítem completo lo declara el módulo que lo
// escribe (WIZ-77).
export const MEMBERSHIP_ITEM_TYPE = "MEMBERSHIP";

export interface MembershipDynamoDBSchema {
  ItemType: typeof MEMBERSHIP_ITEM_TYPE;
  ResourceId: ULID;
  ResourceType: MembershipResourceType;
  AccountId: ULID;
  Role: MembershipRole;
}
