import { AuthorizeRequestUseCase } from "../../../authorization/application/authorize-request.usecase";
import { readRoutePolicy } from "../../../authorization/handlers/private-route";
import { DynamoDBClinicOrganizations } from "../../../authorization/infrastructure/persistence/dynamodb/clinic-organizations";
import { SessionRepository } from "../../../authorization/infrastructure/persistence/dynamodb/session.repository";
import { getClient } from "../../../dynamodb/client";
import { requireEnv } from "../../../env";
import { ListPatientsUseCase } from "../application/list-patients.usecase";
import { DynamoDBAccountPlans } from "../infrastructure/persistence/dynamodb/account-plans";
import { DynamoDBBookingDirectory } from "../infrastructure/persistence/dynamodb/booking-directory";
import { DynamoDBOrganizationClinics } from "../infrastructure/persistence/dynamodb/organization-clinics";
import { DynamoDBPatientRecords } from "../infrastructure/persistence/dynamodb/patient-records";
import type { ListPatientsHttpDependencies } from "./list-patients.http";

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
