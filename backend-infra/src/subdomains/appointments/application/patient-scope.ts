import type { ULID } from "ulid";
import { z } from "zod";
import type {
  IPatientRecords,
  PatientAppointment,
  PatientRecord,
} from "../domain/repository/patient-records.repository";
import type { IBookingDirectory } from "./ports/booking-directory.port";
import type { IOrganizationClinics } from "./ports/organization-clinics.port";

/** De dónde son los pacientes: una sede o una organización. */
export type PatientScopeRequest =
  | { kind: "CLINIC"; clinicId: ULID }
  | { kind: "ORGANIZATION"; organizationId: ULID };

/** La organización y las sedes cuyas citas cuentan. */
export interface ResolvedScope {
  organizationId: ULID;
  clinicIds: ULID[];
}

export interface PatientScopeDependencies {
  directory: Pick<IBookingDirectory, "findClinic">;
  organizationClinics: IOrganizationClinics;
}

/**
 * El alcance de una página de pacientes (docs/spec/patient-records): la sede
 * con su organización, o las sedes de la organización. La cuenta es la de la
 * membership; una sede de otra cuenta no tiene alcance.
 */
export const resolvePatientScope = async (
  { directory, organizationClinics }: PatientScopeDependencies,
  accountId: ULID,
  scope: PatientScopeRequest,
): Promise<ResolvedScope | undefined> => {
  if (scope.kind === "ORGANIZATION") {
    const clinicIds = await organizationClinics.findClinicIds(
      accountId,
      scope.organizationId,
    );
    return { organizationId: scope.organizationId, clinicIds };
  }
  const clinic = await directory.findClinic(scope.clinicId);
  if (!clinic || clinic.accountId !== accountId) return undefined;
  return { organizationId: clinic.organizationId, clinicIds: [clinic.id] };
};

/**
 * El alcance según el recurso del camino; la policy ya comprobó que es un
 * ULID y que quien pide es miembro.
 */
export const scopeOfResource = (
  resourceType: "CLINIC" | "ORGANIZATION",
  resourceId: ULID,
): PatientScopeRequest =>
  resourceType === "CLINIC"
    ? { kind: "CLINIC", clinicId: resourceId }
    : { kind: "ORGANIZATION", organizationId: resourceId };

export interface PatientInScope {
  scope: ResolvedScope;
  patient: PatientRecord;
  appointments: PatientAppointment[];
}

/**
 * La ficha, si es de la cuenta y tiene una cita en el alcance; si no, para
 * este pedido no existe. Un id que no es un ULID tampoco es de nadie.
 */
export const findPatientInScope = async (
  dependencies: PatientScopeDependencies & {
    records: Pick<IPatientRecords, "findPatient" | "findAppointmentsOf">;
  },
  accountId: ULID,
  scopeRequest: PatientScopeRequest,
  rawPatientId: string,
): Promise<PatientInScope | undefined> => {
  const parsedId = z.ulid().safeParse(rawPatientId);
  if (!parsedId.success) return undefined;
  const patientId = parsedId.data.toUpperCase() as ULID;
  // La ficha y sus citas se leen a la vez que el alcance, antes de saber si
  // son de la cuenta: ahorra una ronda de lecturas, y lo que no es de la
  // cuenta se descarta aquí sin salir en la respuesta ni en los logs.
  const [scope, patient, appointments] = await Promise.all([
    resolvePatientScope(dependencies, accountId, scopeRequest),
    dependencies.records.findPatient(patientId),
    dependencies.records.findAppointmentsOf(patientId),
  ]);
  if (!scope || !patient || patient.accountId !== accountId) return undefined;
  const inScope = appointments.some(({ clinicId }) =>
    scope.clinicIds.includes(clinicId),
  );
  return inScope ? { scope, patient, appointments } : undefined;
};
