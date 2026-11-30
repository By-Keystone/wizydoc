import { type ULID, ulid } from "ulid";
import type { EmailVO } from "./value-objects/email.vo";
import type { PersonNameVO } from "./value-objects/person-name.vo";
import type { PhoneVO } from "./value-objects/phone.vo";
import type { TreatmentVO } from "./value-objects/treatment.vo";

// Lo que la persona escribe en «Tus datos». Se guarda después del registro, así
// que un usuario puede no tenerlos todavía.
export interface PersonalData {
  givenName: PersonNameVO;
  familyName: PersonNameVO;
  phone: PhoneVO;
  treatment: TreatmentVO | null;
}

export interface User extends Partial<PersonalData> {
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
