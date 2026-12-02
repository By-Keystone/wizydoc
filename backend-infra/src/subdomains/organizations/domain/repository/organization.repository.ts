import type {
  AccountOrganization,
  OwnerOrganization,
} from "../organization.entity";

/** Cómo terminó la transacción que crea la organización. */
export type CreateOrganizationOutcome =
  | "created"
  // Un pedido idéntico ya la creó: no se escribió nada.
  | "repeated"
  // Un pedido idéntico la está creando ahora mismo.
  | "in-flight"
  // La cuenta ya tiene una organización con ese nombre: no se escribió nada.
  | "name-taken";

/** Cómo terminó crear una organización vacía desde «Elige dónde entrar». */
export type CreateAccountOrganizationOutcome = "created" | "name-taken";

export interface IOrganizations {
  createOwnerOrganization(
    ownerOrganization: OwnerOrganization,
    idempotency: { key: string; now: Date },
  ): Promise<CreateOrganizationOutcome>;
  createAccountOrganization(
    accountOrganization: AccountOrganization,
  ): Promise<CreateAccountOrganizationOutcome>;
}
