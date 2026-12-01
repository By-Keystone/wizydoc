import type { OwnerOrganization } from "../organization.entity";

/** Cómo terminó la transacción que crea la organización. */
export type CreateOrganizationOutcome =
  | "created"
  // Un pedido idéntico ya la creó: no se escribió nada.
  | "repeated"
  // Un pedido idéntico la está creando ahora mismo.
  | "in-flight";

export interface IOrganizations {
  createOwnerOrganization(
    ownerOrganization: OwnerOrganization,
    idempotency: { key: string; now: Date },
  ): Promise<CreateOrganizationOutcome>;
}
