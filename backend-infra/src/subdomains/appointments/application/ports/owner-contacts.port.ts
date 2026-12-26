import type { ULID } from "ulid";

// La cuenta y el usuario los escribe `users`: aquí sólo se lee el contacto del
// dueño, para los avisos del tope, y el del médico, para el aviso de una
// cancelación (contracts.test.ts).
export interface OwnerContact {
  email: string;
  /** `null` mientras no completa sus datos personales. */
  givenName: string | null;
  familyName: string | null;
}

export interface IOwnerContacts {
  findOwner(accountId: ULID): Promise<OwnerContact | undefined>;
  findUser(userId: ULID): Promise<OwnerContact | undefined>;
}
