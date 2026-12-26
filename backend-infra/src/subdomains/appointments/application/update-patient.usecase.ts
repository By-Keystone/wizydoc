import type { ULID } from "ulid";
import { z } from "zod";
import type { MembershipRole } from "../../../authorization/domain/membership.entity";
import { includesPatientRecord } from "../domain/plan-features";
import type {
  IPatientRecords,
  PatientRecordChange,
} from "../domain/repository/patient-records.repository";
import {
  findPatientInScope,
  type PatientScopeDependencies,
  type PatientScopeRequest,
} from "./patient-scope";
import type { IAccountPlans } from "./ports/account-plans.port";

// Railway no tenía largos máximos (Postgres guarda texto sin tope); aquí la
// ficha es un solo ítem de DynamoDB, que no pasa de 400 KB.
const SHORT_TEXT = 200;
const LONG_TEXT = 5000;
const MAX_ALLERGIES = 100;

const tooLong = (max: number) => ({ error: `Escribe hasta ${max} caracteres` });
const requiredText = (empty: string) =>
  z
    .string({ error: empty })
    .trim()
    .min(1, { error: empty })
    .max(SHORT_TEXT, tooLong(SHORT_TEXT));
const optionalText = (max: number) =>
  z
    .string({ error: "Escribe un texto" })
    .trim()
    .max(max, tooLong(max))
    .nullable();

/** Los campos de Railway; el documento no está: identifica la ficha. */
export const updatePatientBodySchema = z.object(
  {
    name: requiredText("Escribe el nombre").optional(),
    lastName: requiredText("Escribe el apellido").optional(),
    phone: requiredText("Escribe el teléfono").optional(),
    email: z
      .email({ error: "Escribe un correo válido" })
      .max(SHORT_TEXT, tooLong(SHORT_TEXT))
      .optional(),
    birthDate: z.iso
      .date({ error: "La fecha de nacimiento no es válida" })
      .nullable()
      .optional(),
    sex: optionalText(SHORT_TEXT).optional(),
    emergencyContact: optionalText(SHORT_TEXT).optional(),
    insurer: optionalText(SHORT_TEXT).optional(),
    bloodType: optionalText(SHORT_TEXT).optional(),
    allergies: z
      .array(
        z
          .string({ error: "Escribe cada alergia" })
          .trim()
          .min(1, { error: "Escribe cada alergia" })
          .max(SHORT_TEXT, tooLong(SHORT_TEXT)),
        { error: "Las alergias no son válidas" },
      )
      .max(MAX_ALLERGIES, {
        error: `Anota hasta ${MAX_ALLERGIES} alergias`,
      })
      .optional(),
    background: optionalText(LONG_TEXT).optional(),
    medications: optionalText(LONG_TEXT).optional(),
    /** La casilla «sin alergias conocidas» del formulario. */
    allergiesReviewed: z
      .boolean({ error: "La revisión de alergias no es válida" })
      .optional(),
  },
  { error: "Los datos del paciente no son válidos" },
);

export type UpdatePatientBody = z.infer<typeof updatePatientBodySchema>;

/**
 * Datos de salud: los edita el personal sanitario. El resto de la ficha
 * (identificación y contacto) lo corrige cualquier miembro.
 */
const HEALTH_FIELDS = [
  "bloodType",
  "allergies",
  "background",
  "medications",
  "allergiesReviewed",
] as const satisfies readonly (keyof UpdatePatientBody)[];

const HEALTH_DATA_EDITORS: readonly MembershipRole[] = ["ADMIN", "DOCTOR"];

export type UpdatePatientResult =
  | { kind: "not-in-plan" }
  | { kind: "invalid"; message: string }
  | { kind: "not-found" }
  | { kind: "health-data-forbidden" }
  | { kind: "updated" };

export interface UpdatePatientInput {
  /** La de la membership que resolvió la policy, nunca un dato del pedido. */
  accountId: ULID;
  /** El rol de la policy: el mayor entre el directo y el heredado. */
  role: MembershipRole;
  userId: ULID;
  scope: PatientScopeRequest;
  /** El del camino, sin validar. */
  patientId: string;
  /** El cuerpo, sin validar: el plan va antes que el 400. */
  body: unknown;
}

/**
 * La revisión de alergias, como en Railway: con fecha, a este paciente se le
 * preguntó. La sella marcar la casilla o anotar una alergia; la borra
 * desmarcarla sin alergias.
 */
const allergiesReviewOf = ({
  allergies,
  allergiesReviewed,
}: UpdatePatientBody): PatientRecordChange["allergiesReview"] => {
  const hasAllergies = (allergies?.length ?? 0) > 0;
  if (allergiesReviewed === false && !hasAllergies) return "clear";
  if (allergiesReviewed || hasAllergies) return "stamp";
  return undefined;
};

/** Editar la ficha de un paciente del alcance (docs/spec/patient-records). */
export class UpdatePatientUseCase {
  constructor(
    private readonly plans: IAccountPlans,
    private readonly scopes: PatientScopeDependencies,
    private readonly records: IPatientRecords,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async execute(input: UpdatePatientInput): Promise<UpdatePatientResult> {
    const plan = await this.plans.findPlan(input.accountId);
    if (!plan || !includesPatientRecord(plan)) return { kind: "not-in-plan" };
    // Sin cuerpo, o con un JSON roto, no hay qué cambiar: 400.
    const body = updatePatientBodySchema.safeParse(input.body);
    if (!body.success) {
      return {
        kind: "invalid",
        message: body.error.issues[0]?.message ?? "Los datos no son válidos",
      };
    }
    const found = await findPatientInScope(
      { ...this.scopes, records: this.records },
      input.accountId,
      input.scope,
      input.patientId,
    );
    if (!found) return { kind: "not-found" };
    const touchesHealthData = HEALTH_FIELDS.some(
      (field) => body.data[field] !== undefined,
    );
    if (touchesHealthData && !HEALTH_DATA_EDITORS.includes(input.role)) {
      return { kind: "health-data-forbidden" };
    }

    const { allergiesReviewed: _checkbox, ...fields } = body.data;
    const updated = await this.records.updatePatient(
      found.patient.id,
      input.accountId,
      { ...fields, allergiesReview: allergiesReviewOf(body.data) },
      { by: input.userId, at: this.now() },
    );
    return updated ? { kind: "updated" } : { kind: "not-found" };
  }
}
