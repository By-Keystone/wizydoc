import { getClient } from "../../../dynamodb/client";
import { requireEnv } from "../../../env";
import type { PublicApiGatewayEvent } from "../../../http/api-gateway";
import { BookingLink } from "../application/booking-link";
import { GetBookingStatusUseCase } from "../application/get-booking-status.usecase";
import { DynamoDBAccountPlans } from "../infrastructure/persistence/dynamodb/account-plans";
import { AppointmentRepository } from "../infrastructure/persistence/dynamodb/appointment.repository";
import { DynamoDBBookingDirectory } from "../infrastructure/persistence/dynamodb/booking-directory";
import { handleGetBookingStatus } from "./get-booking-status.http";

const tableName = requireEnv("TABLE_NAME");
const documentClient = getClient();

const dependencies = {
  getBookingStatus: new GetBookingStatusUseCase(
    new DynamoDBBookingDirectory(documentClient, tableName),
    new BookingLink(
      new DynamoDBAccountPlans(documentClient, tableName),
      new AppointmentRepository(documentClient, tableName),
    ),
  ),
};

export const handler = (event: PublicApiGatewayEvent) =>
  handleGetBookingStatus(event, dependencies);
