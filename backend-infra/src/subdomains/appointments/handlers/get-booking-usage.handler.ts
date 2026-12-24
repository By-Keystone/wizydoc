import { AuthorizeRequestUseCase } from "../../../authorization/application/authorize-request.usecase";
import { readRoutePolicy } from "../../../authorization/handlers/private-route";
import { DynamoDBClinicOrganizations } from "../../../authorization/infrastructure/persistence/dynamodb/clinic-organizations";
import { SessionRepository } from "../../../authorization/infrastructure/persistence/dynamodb/session.repository";
import { getClient } from "../../../dynamodb/client";
import { requireEnv } from "../../../env";
import type { PrivateApiGatewayEvent } from "../../../http/api-gateway";
import { GetBookingUsageUseCase } from "../application/get-booking-usage.usecase";
import { DynamoDBAccountPlans } from "../infrastructure/persistence/dynamodb/account-plans";
import { AppointmentRepository } from "../infrastructure/persistence/dynamodb/appointment.repository";
import { DynamoDBBookingDirectory } from "../infrastructure/persistence/dynamodb/booking-directory";
import { DynamoDBMissedBookings } from "../infrastructure/persistence/dynamodb/missed-bookings";
import { handleGetBookingUsage } from "./get-booking-usage.http";

const tableName = requireEnv("TABLE_NAME");
const documentClient = getClient();

const dependencies = {
  authorizeRequest: new AuthorizeRequestUseCase(
    new SessionRepository(documentClient, tableName),
    new DynamoDBClinicOrganizations(documentClient, tableName),
    readRoutePolicy(),
  ),
  getBookingUsage: new GetBookingUsageUseCase(
    new DynamoDBAccountPlans(documentClient, tableName),
    new AppointmentRepository(documentClient, tableName),
    new DynamoDBMissedBookings(documentClient, tableName),
    new DynamoDBBookingDirectory(documentClient, tableName),
  ),
};

export const handler = (event: PrivateApiGatewayEvent) =>
  handleGetBookingUsage(event, dependencies);
