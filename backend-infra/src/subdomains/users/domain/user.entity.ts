import { type ULID, ulid } from "ulid";
import type { EmailVO } from "./value-objects/email.vo";

export interface User {
  id: ULID;
  email: EmailVO;
  confirmed: boolean;
  accountId: ULID;
  cognitoSub?: string;
}

export interface CreateUserInput {
  email: EmailVO;
  cognitoSub: string;
  accountId: ULID;
}

export const createUser = ({
  email,
  cognitoSub,
  accountId,
}: CreateUserInput): User => ({
  id: ulid(),
  email,
  cognitoSub,
  confirmed: true,
  accountId,
});
