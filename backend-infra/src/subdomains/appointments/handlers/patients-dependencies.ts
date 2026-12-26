import { AuthorizeRequestUseCase } from "../../../authorization/application/authorize-request.usecase";
import { readRoutePolicy } from "../../../authorization/handlers/private-route";
import { DynamoDBClinicOrganizations } from "../../../authorization/infrastructure/persistence/dynamodb/clinic-organizations";
import { SessionRepository } from "../../../authorization/infrastructure/persistence/dynamodb/session.repository";
import { getClient } from "../../../dynamodb/client";
import { requireEnv } from "../../../env";
import { GetPatientUseCase } from "../application/get-patient.usecase";
import { ListPatientsUseCase } from "../application/list-patients.usecase";
import { UpdatePatientUseCase } from "../application/update-patient.usecase";
import { DynamoDBAccountPlans } from "../infrastructure/persistence/dynamodb/account-plans";
import { DynamoDBBookingDirectory } from "../infrastructure/persistence/dynamodb/booking-directory";
import { DynamoDBOrganizationClinics } from "../infrastructure/persistence/dynamodb/organization-clinics";
import { DynamoDBPatientRecords } from "../infrastructure/persistence/dynamodb/patient-records";
import type { GetPatientHttpDependencies } from "./get-patient.http";
import type { ListPatientsHttpDependencies } from "./list-patients.http";
import type { UpdatePatientHttpDependencies } from "./update-patient.http";

/**
 * Las piezas de la lista y de la búsqueda. La misma Lambda, con otra policy,
 * sirve a la sede y a la organización: el alcance sale de su `resourceType`.
 */
export const buildPatientsDependencies = (): ListPatientsHttpDependencies => {
  const tableName = requireEnv("TABLE_NAME");
  const documentClient = getClient();
  const routePolicy = readRoutePolicy();
  return {
    authorizeRequest: new AuthorizeRequestUseCase(
      new SessionRepository(documentClient, tableName),
      new DynamoDBClinicOrganizations(documentClient, tableName),
      routePolicy,
    ),
    listPatients: new ListPatientsUseCase(
      new DynamoDBAccountPlans(documentClient, tableName),
      new DynamoDBBookingDirectory(documentClient, tableName),
      new DynamoDBOrganizationClinics(documentClient, tableName),
      new DynamoDBPatientRecords(documentClient, tableName),
    ),
    resourceType:
      routePolicy.resourceType === "ORGANIZATION" ? "ORGANIZATION" : "CLINIC",
  };
};

/** Las piezas de la ficha, con el mismo alcance que la lista. */
export const buildPatientDependencies = (): GetPatientHttpDependencies => {
  const tableName = requireEnv("TABLE_NAME");
  const documentClient = getClient();
  const routePolicy = readRoutePolicy();
  const directory = new DynamoDBBookingDirectory(documentClient, tableName);
  return {
    authorizeRequest: new AuthorizeRequestUseCase(
      new SessionRepository(documentClient, tableName),
      new DynamoDBClinicOrganizations(documentClient, tableName),
      routePolicy,
    ),
    getPatient: new GetPatientUseCase(
      new DynamoDBAccountPlans(documentClient, tableName),
      {
        directory,
        organizationClinics: new DynamoDBOrganizationClinics(
          documentClient,
          tableName,
        ),
      },
      directory,
      new DynamoDBPatientRecords(documentClient, tableName),
    ),
    resourceType:
      routePolicy.resourceType === "ORGANIZATION" ? "ORGANIZATION" : "CLINIC",
  };
};

/** Las piezas de la edición: el mismo alcance que la ficha. */
export const buildUpdatePatientDependencies =
  (): UpdatePatientHttpDependencies => {
    const tableName = requireEnv("TABLE_NAME");
    const documentClient = getClient();
    const routePolicy = readRoutePolicy();
    return {
      authorizeRequest: new AuthorizeRequestUseCase(
        new SessionRepository(documentClient, tableName),
        new DynamoDBClinicOrganizations(documentClient, tableName),
        routePolicy,
      ),
      updatePatient: new UpdatePatientUseCase(
        new DynamoDBAccountPlans(documentClient, tableName),
        {
          directory: new DynamoDBBookingDirectory(documentClient, tableName),
          organizationClinics: new DynamoDBOrganizationClinics(
            documentClient,
            tableName,
          ),
        },
        new DynamoDBPatientRecords(documentClient, tableName),
      ),
      resourceType:
        routePolicy.resourceType === "ORGANIZATION" ? "ORGANIZATION" : "CLINIC",
    };
  };
