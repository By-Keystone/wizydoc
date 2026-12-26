import type { ULID } from "ulid";
import { z } from "zod";
import type { AppointmentStatus } from "../domain/appointment.entity";
import { doctorDisplayName } from "../domain/doctor-name";
import { buildPatientMetrics } from "../domain/patient-metrics";
import { includesPatientRecord } from "../domain/plan-features";
import type {
  IPatientRecords,
  PatientRecord,
} from "../domain/repository/patient-records.repository";
import {
  type PatientScopeDependencies,
  type PatientScopeRequest,
  resolvePatientScope,
} from "./patient-scope";
import type { IAccountPlans } from "./ports/account-plans.port";
import type { IBookingDirectory } from "./ports/booking-directory.port";

/** La ficha como la responde la ruta, con las fechas en ISO. */
export interface PatientRecordView
  extends Omit<
    PatientRecord,
    "accountId" | "allergiesReviewedAt" | "updatedAt"
  > {
  allergiesReviewedAt: string | null;
  updatedAt: string;
}

export interface PatientHistoryEntry {
  id: ULID;
  scheduledAt: string;
  status: AppointmentStatus;
  specialty: string;
  durationMinutes: number;
  clinicName: string;
  doctorName: string;
}

export interface PatientDetail {
  patient: PatientRecordView;
  history: PatientHistoryEntry[];
  metrics: {
    totalAppointments: number;
    completedCount: number;
    noShowCount: number;
    firstVisitAt: string | null;
    lastVisitAt: string | null;
    nextAppointmentAt: string | null;
  };
}

export type GetPatientResult =
  | { kind: "not-in-plan" }
  | { kind: "not-found" }
  | { kind: "found"; detail: PatientDetail };

export interface GetPatientInput {
  /** La de la membership que resolvió la policy, nunca un dato del pedido. */
  accountId: ULID;
  scope: PatientScopeRequest;
  /** El del camino, sin validar: el plan va antes que el 404. */
  patientId: string;
}

const isoOrNull = (date: Date | null) => date?.toISOString() ?? null;

/**
 * La ficha de un paciente del alcance (docs/spec/patient-records): sus datos,
 * su historial en las sedes de la organización y sus métricas. Un paciente de
 * otra cuenta, o sin citas en el alcance, no existe para este pedido.
 */
export class GetPatientUseCase {
  constructor(
    private readonly plans: IAccountPlans,
    private readonly scopes: PatientScopeDependencies,
    private readonly directory: Pick<
      IBookingDirectory,
      "findClinic" | "findDoctorName"
    >,
    private readonly records: IPatientRecords,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async execute(input: GetPatientInput): Promise<GetPatientResult> {
    const plan = await this.plans.findPlan(input.accountId);
    if (!plan || !includesPatientRecord(plan)) return { kind: "not-in-plan" };
    // Un id que no es un ULID no es de nadie: 404, como el que no existe.
    const parsedId = z.ulid().safeParse(input.patientId);
    if (!parsedId.success) return { kind: "not-found" };
    const patientId = parsedId.data.toUpperCase() as ULID;
    // La ficha y sus citas se leen a la vez que el alcance, antes de saber si
    // son de la cuenta: ahorra una ronda de lecturas, y lo que no es de la
    // cuenta se descarta abajo sin salir en la respuesta ni en los logs.
    const [scope, patient, appointments] = await Promise.all([
      resolvePatientScope(this.scopes, input.accountId, input.scope),
      this.records.findPatient(patientId),
      this.records.findAppointmentsOf(patientId),
    ]);
    if (!scope || !patient || patient.accountId !== input.accountId) {
      return { kind: "not-found" };
    }
    if (
      !appointments.some(({ clinicId }) => scope.clinicIds.includes(clinicId))
    ) {
      return { kind: "not-found" };
    }

    // Las de todas las sedes de la organización; las de otra, no.
    const inOrganization = appointments
      .filter(({ organizationId }) => organizationId === scope.organizationId)
      .sort((a, b) => b.scheduledAt.getTime() - a.scheduledAt.getTime());
    const [clinicNames, doctorNames] = await Promise.all([
      this.namesOf(
        inOrganization.map(({ clinicId }) => clinicId),
        async (id) => (await this.directory.findClinic(id))?.name,
      ),
      this.namesOf(
        inOrganization.map(({ doctorUserId }) => doctorUserId),
        async (id) => {
          const name = await this.directory.findDoctorName(id);
          return name && doctorDisplayName(name);
        },
      ),
    ]);
    const metrics = buildPatientMetrics(inOrganization, this.now());
    const { accountId: _account, ...record } = patient;
    return {
      kind: "found",
      detail: {
        patient: {
          ...record,
          allergiesReviewedAt: isoOrNull(record.allergiesReviewedAt),
          updatedAt: record.updatedAt.toISOString(),
        },
        history: inOrganization.map((appointment) => ({
          id: appointment.id,
          scheduledAt: appointment.scheduledAt.toISOString(),
          status: appointment.status,
          specialty: appointment.specialty,
          durationMinutes: appointment.durationMinutes,
          clinicName: clinicNames.get(appointment.clinicId) ?? "",
          doctorName: doctorNames.get(appointment.doctorUserId) ?? "",
        })),
        metrics: {
          ...metrics,
          firstVisitAt: isoOrNull(metrics.firstVisitAt),
          lastVisitAt: isoOrNull(metrics.lastVisitAt),
          nextAppointmentAt: isoOrNull(metrics.nextAppointmentAt),
        },
      },
    };
  }

  /** Cada nombre una sola vez, aunque se repita en el historial. */
  private async namesOf(
    ids: readonly ULID[],
    find: (id: ULID) => Promise<string | undefined>,
  ): Promise<Map<ULID, string>> {
    const unique = [...new Set(ids)];
    const names = await Promise.all(unique.map(find));
    return new Map(
      unique.flatMap((id, index) => {
        const name = names[index];
        return name ? [[id, name] as const] : [];
      }),
    );
  }
}
