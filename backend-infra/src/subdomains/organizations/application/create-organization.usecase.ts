import type { ULID } from "ulid";
import { z } from "zod";
import { INVALID_REQUEST } from "../../../http/messages";
import { idempotencyKey } from "../../../idempotency/idempotency-key";
import { specialtySchema } from "../../../specialties";
import { trimmedTextSchema } from "../../../trimmed-text";
import type { IOrganizations } from "../domain/repository/organization.repository";
import { createOwnerOrganization } from "../domain/organization.entity";
import type { IAccountOwners } from "./ports/account-owners.port";
import type { IIdempotentResponses } from "./ports/idempotent-responses.port";

export const CREATE_ORGANIZATION_ROUTE = "POST /api/organizations";

const MISSING_SPECIALTY = "Elige tu especialidad.";

export const createOrganizationInputSchema = z.object(
  {
    name: trimmedTextSchema({
      maxLength: 100,
      missing: "Escribe el nombre de tu consultorio.",
      tooLong:
        "El nombre del consultorio no puede tener más de 100 caracteres.",
    }),
    address: trimmedTextSchema({
      maxLength: 200,
      missing: "Escribe la dirección de tu consultorio.",
      tooLong: "La dirección no puede tener más de 200 caracteres.",
    }),
    // De la lista fija, como «Dónde atiendes»: así buscar médicos por
    // especialidad funciona también con la del onboarding
    // (docs/spec/onboarding-specialty-list/spec.md).
    specialty: z
      .string({ error: MISSING_SPECIALTY })
      .trim()
      .min(1, { error: MISSING_SPECIALTY })
      .pipe(specialtySchema("Elige tu especialidad de la lista.")),
  },
  { error: INVALID_REQUEST },
);

export type CreateOrganizationInput = z.output<
  typeof createOrganizationInputSchema
>;

export type CreateOrganizationResult =
  | { kind: "created"; organizationId: ULID; clinicId: ULID }
  | { kind: "not-account-owner" }
  | { kind: "in-flight" }
  | { kind: "name-taken" };

export class CreateOrganizationUseCase {
  constructor(
    private readonly owners: IAccountOwners,
    private readonly organizations: IOrganizations,
    private readonly idempotentResponses: IIdempotentResponses,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async execute(
    { id: userId, accountId }: { id: ULID; accountId: ULID },
    input: CreateOrganizationInput,
  ): Promise<CreateOrganizationResult> {
    if ((await this.owners.findOwnerUserId(accountId)) !== userId) {
      return { kind: "not-account-owner" };
    }

    const now = this.now();
    const ownerOrganization = createOwnerOrganization(
      { ownerUserId: userId, accountId, ...input },
      now,
    );
    const key = idempotencyKey(
      { route: CREATE_ORGANIZATION_ROUTE, accountId, userId },
      input,
    );

    const outcome = await this.organizations.createOwnerOrganization(
      ownerOrganization,
      { key, now },
    );
    if (outcome === "created") {
      return {
        kind: "created",
        organizationId: ownerOrganization.organization.id,
        clinicId: ownerOrganization.clinic.id,
      };
    }
    if (outcome === "in-flight") return { kind: "in-flight" };
    if (outcome === "name-taken") return { kind: "name-taken" };

    // Un pedido idéntico ya la creó: se responde lo mismo que entonces.
    const previous = await this.idempotentResponses.findResponse(key, now);
    if (!previous?.organizationId || !previous.clinicId) {
      return { kind: "in-flight" };
    }
    return {
      kind: "created",
      organizationId: previous.organizationId,
      clinicId: previous.clinicId,
    };
  }
}
