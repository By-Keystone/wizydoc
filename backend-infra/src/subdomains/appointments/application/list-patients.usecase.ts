import type { ULID } from "ulid";
import { z } from "zod";
import { buildPatientMetrics } from "../domain/patient-metrics";
import { matchesSearch } from "../domain/patient-search";
import { includesPatientRecord } from "../domain/plan-features";
import type {
  IPatientRecords,
  PatientSummary,
} from "../domain/repository/patient-records.repository";
import type { IAccountPlans } from "./ports/account-plans.port";
import type { IBookingDirectory } from "./ports/booking-directory.port";
import type { IOrganizationClinics } from "./ports/organization-clinics.port";

const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 100;
const SEARCH_MIN_CHARACTERS = 2;
const SEARCH_MAX_CHARACTERS = 80;
// Cuántas fichas se revisan a la vez: sus citas se leen en paralelo.
const SCOPE_CHECK_BATCH = 25;
// El tope de un pedido: en una cuenta con varias organizaciones, la lista de
// una chica o una búsqueda que coincide con casi todo podría recorrer miles de
// fichas. Al llegar al tope, la página sale como esté, con `hasMore` y la
// última ficha revisada como `nextFrom`, para seguir desde ahí.
const MAX_PATIENTS_READ = 500;
const MAX_SCOPE_CHECKS = 200;

const limitError = { error: `El límite va de 1 a ${MAX_LIMIT}` };
const limitSchema = (number: z.ZodNumber) =>
  number.int(limitError).min(1, limitError).max(MAX_LIMIT, limitError);
// En mayúsculas: el ULID se compara como texto con los de la tabla.
const fromSchema = z
  .ulid({ error: "La página pedida no es válida" })
  .transform((id) => id.toUpperCase())
  .optional();

export const listPatientsQuerySchema = z.object(
  {
    limit: limitSchema(z.coerce.number(limitError)).default(DEFAULT_LIMIT),
    from: fromSchema,
  },
  { error: "La consulta no es válida" },
);

const TOO_SHORT = `Escribe al menos ${SEARCH_MIN_CHARACTERS} letras o números`;
const charactersOf = (term: string) => term.replaceAll(" ", "").length;

// Los mensajes del api de Railway; el largo, sin contar espacios (spec).
const searchTermSchema = z
  .string({ error: TOO_SHORT })
  .transform((term) => term.trim().replace(/\s+/g, " "))
  .refine((term) => charactersOf(term) >= SEARCH_MIN_CHARACTERS, {
    error: TOO_SHORT,
  })
  .refine((term) => charactersOf(term) <= SEARCH_MAX_CHARACTERS, {
    error: `La búsqueda admite hasta ${SEARCH_MAX_CHARACTERS} caracteres`,
  });

export const searchPatientsBodySchema = z.object(
  {
    limit: limitSchema(z.number(limitError)).default(DEFAULT_LIMIT),
    from: fromSchema,
    search: searchTermSchema,
  },
  // Sin cuerpo, como un término vacío.
  { error: TOO_SHORT },
);

/** De dónde son los pacientes: una sede o una organización. */
export type PatientScopeRequest =
  | { kind: "CLINIC"; clinicId: ULID }
  | { kind: "ORGANIZATION"; organizationId: ULID };

export interface ListPatientsInput {
  /** La de la membership que resolvió la policy, nunca un dato del pedido. */
  accountId: ULID;
  scope: PatientScopeRequest;
  limit: number;
  from?: ULID;
  search?: string;
}

export interface PatientListEntry extends PatientSummary {
  totalAppointments: number;
  completedCount: number;
  noShowCount: number;
  firstVisitAt: string | null;
  lastVisitAt: string | null;
  nextAppointmentAt: string | null;
}

export type ListPatientsResult =
  | { kind: "not-in-plan" }
  | { kind: "not-found" }
  | {
      kind: "found";
      patients: PatientListEntry[];
      hasMore: boolean;
      nextFrom: ULID | null;
    };

interface ResolvedScope {
  organizationId: ULID;
  clinicIds: ULID[];
}

const isoOrNull = (date: Date | null) => date?.toISOString() ?? null;

/**
 * La lista y la búsqueda de pacientes de una sede u organización
 * (docs/spec/patient-records): los que tienen alguna cita en su alcance, de la
 * ficha más nueva a la más antigua, con sus métricas en la organización.
 */
export class ListPatientsUseCase {
  constructor(
    private readonly plans: IAccountPlans,
    private readonly directory: Pick<IBookingDirectory, "findClinic">,
    private readonly organizationClinics: IOrganizationClinics,
    private readonly records: IPatientRecords,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async execute(input: ListPatientsInput): Promise<ListPatientsResult> {
    const plan = await this.plans.findPlan(input.accountId);
    if (!plan || !includesPatientRecord(plan)) return { kind: "not-in-plan" };
    const scope = await this.resolve(input.accountId, input.scope);
    if (!scope) return { kind: "not-found" };
    // Una organización sin sedes, recién creada, no tiene pacientes.
    if (scope.clinicIds.length === 0) {
      return { kind: "found", patients: [], hasMore: false, nextFrom: null };
    }

    const { search, from, limit } = input;
    const now = this.now();
    const page: PatientListEntry[] = [];
    let batch: PatientSummary[] = [];
    let read = 0;
    let checks = 0;
    let lastRead: ULID | undefined;
    let budgetSpent = false;
    let firstBatch = true;
    // Las fichas de la cuenta llegan de la más nueva a la más antigua; cada
    // tanda lee en paralelo las citas de sus pacientes, que dicen si son del
    // alcance y dan sus métricas. Para con `limit + 1`, para saber si hay más.
    const checkBatch = async () => {
      const checked = await Promise.all(
        batch.map((patient) => this.entryIfInScope(patient, scope, now)),
      );
      checks += batch.length;
      batch = [];
      firstBatch = false;
      for (const entry of checked) {
        if (entry && page.length <= limit) page.push(entry);
      }
    };
    for await (const patient of this.records.accountPatients(
      input.accountId,
      from,
    )) {
      read += 1;
      lastRead = patient.id;
      if (!search || matchesSearch(patient, search)) batch.push(patient);
      // La primera tanda, justo lo que falta: con un médico y una sede, la
      // página no lee de más. Las siguientes, de 25: si faltan pocas en una
      // cuenta con varias sedes, no se revisan de a una y en serie.
      const size = firstBatch
        ? Math.min(SCOPE_CHECK_BATCH, limit + 1 - page.length)
        : SCOPE_CHECK_BATCH;
      if (batch.length >= size) {
        await checkBatch();
        if (page.length > limit) break;
      }
      if (read >= MAX_PATIENTS_READ || checks >= MAX_SCOPE_CHECKS) {
        budgetSpent = true;
        break;
      }
    }
    if (page.length <= limit && batch.length > 0) await checkBatch();

    if (page.length > limit) {
      const patients = page.slice(0, limit);
      return {
        kind: "found",
        patients,
        hasMore: true,
        nextFrom: patients.at(-1)?.id ?? null,
      };
    }
    // Con el tope gastado, quedan fichas sin revisar: se sigue desde la
    // última revisada, que ya no vuelve a salir.
    return {
      kind: "found",
      patients: page,
      hasMore: budgetSpent,
      nextFrom: budgetSpent ? (lastRead ?? null) : null,
    };
  }

  /**
   * La ficha con sus métricas si tiene alguna cita en una sede del alcance;
   * si no, `undefined`. Las métricas cuentan sólo las de la organización.
   */
  private async entryIfInScope(
    patient: PatientSummary,
    scope: ResolvedScope,
    now: Date,
  ): Promise<PatientListEntry | undefined> {
    const appointments = await this.records.findAppointmentsOf(patient.id);
    const inScope = appointments.some(({ clinicId }) =>
      scope.clinicIds.includes(clinicId),
    );
    if (!inScope) return undefined;
    const metrics = buildPatientMetrics(
      appointments.filter(
        ({ organizationId }) => organizationId === scope.organizationId,
      ),
      now,
    );
    return {
      ...patient,
      ...metrics,
      firstVisitAt: isoOrNull(metrics.firstVisitAt),
      lastVisitAt: isoOrNull(metrics.lastVisitAt),
      nextAppointmentAt: isoOrNull(metrics.nextAppointmentAt),
    };
  }

  private async resolve(
    accountId: ULID,
    scope: PatientScopeRequest,
  ): Promise<ResolvedScope | undefined> {
    if (scope.kind === "ORGANIZATION") {
      const clinicIds = await this.organizationClinics.findClinicIds(
        accountId,
        scope.organizationId,
      );
      return { organizationId: scope.organizationId, clinicIds };
    }
    const clinic = await this.directory.findClinic(scope.clinicId);
    if (!clinic || clinic.accountId !== accountId) return undefined;
    return { organizationId: clinic.organizationId, clinicIds: [clinic.id] };
  }
}
