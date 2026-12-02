import type { ULID } from "ulid";
import { z } from "zod";
import type { Membership } from "../../../authorization/domain/membership.entity";
import { INVALID_REQUEST } from "../../../http/messages";
import { trimmedTextSchema } from "../../../trimmed-text";
import { createAccountOrganization } from "../domain/organization.entity";
import type { IOrganizationDirectory } from "../domain/repository/organization-directory.repository";
import type { IOrganizations } from "../domain/repository/organization.repository";
import type { IAccountOwners } from "./ports/account-owners.port";

export const createAccountOrganizationInputSchema = z.object(
  {
    name: trimmedTextSchema({
      maxLength: 100,
      missing: "Escribe el nombre de la organización.",
      tooLong:
        "El nombre de la organización no puede tener más de 100 caracteres.",
    }),
  },
  { error: INVALID_REQUEST },
);

export type CreateAccountOrganizationInput = z.output<
  typeof createAccountOrganizationInputSchema
>;

export type CreateAccountOrganizationResult =
  | { kind: "created"; organizationId: ULID }
  | { kind: "not-allowed" }
  | { kind: "name-taken" };

/**
 * «Crear organización» en «Elige dónde entrar»
 * (docs/spec/workspace-selection/spec.md). Las mismas reglas que el api de
 * Railway: el dueño mientras la cuenta no tenga organizaciones, o un `ADMIN`
 * de alguna organización de la cuenta.
 */
export class CreateAccountOrganizationUseCase {
  constructor(
    private readonly owners: IAccountOwners,
    private readonly directory: IOrganizationDirectory,
    private readonly organizations: IOrganizations,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async execute(
    { id: userId, accountId }: { id: ULID; accountId: ULID },
    memberships: Membership[],
    { name }: CreateAccountOrganizationInput,
  ): Promise<CreateAccountOrganizationResult> {
    if (!(await this.canCreate(userId, accountId, memberships))) {
      return { kind: "not-allowed" };
    }

    const accountOrganization = createAccountOrganization(
      { creatorUserId: userId, accountId, name },
      this.now(),
    );
    const outcome =
      await this.organizations.createAccountOrganization(accountOrganization);
    if (outcome === "name-taken") return { kind: "name-taken" };
    return {
      kind: "created",
      organizationId: accountOrganization.organization.id,
    };
  }

  private async canCreate(
    userId: ULID,
    accountId: ULID,
    memberships: Membership[],
  ): Promise<boolean> {
    const isOrganizationAdmin = memberships.some(
      (membership) =>
        membership.accountId === accountId &&
        membership.resourceType === "ORGANIZATION" &&
        membership.role === "ADMIN",
    );
    if (isOrganizationAdmin) return true;
    if ((await this.owners.findOwnerUserId(accountId)) !== userId) return false;
    return !(await this.directory.hasOrganizations(accountId));
  }
}
