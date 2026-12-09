import { getClient } from "../../../dynamodb/client";
import { requireEnv } from "../../../env";
import type { PublicApiGatewayEvent } from "../../../http/api-gateway";
import { GetBookingClinicUseCase } from "../application/get-booking-clinic.usecase";
import { DynamoDBBookingDirectory } from "../infrastructure/persistence/dynamodb/booking-directory";
import { handleGetBookingClinic } from "./get-booking-clinic.http";

const tableName = requireEnv("TABLE_NAME");

const dependencies = {
  getBookingClinic: new GetBookingClinicUseCase(
    new DynamoDBBookingDirectory(getClient(), tableName),
  ),
};

export const handler = (event: PublicApiGatewayEvent) =>
  handleGetBookingClinic(event, dependencies);
