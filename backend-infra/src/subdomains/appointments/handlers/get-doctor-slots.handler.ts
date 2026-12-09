import { getClient } from "../../../dynamodb/client";
import { requireEnv } from "../../../env";
import type { PublicApiGatewayEvent } from "../../../http/api-gateway";
import { GetDoctorSlotsUseCase } from "../application/get-doctor-slots.usecase";
import { AppointmentRepository } from "../infrastructure/persistence/dynamodb/appointment.repository";
import { DynamoDBBookingDirectory } from "../infrastructure/persistence/dynamodb/booking-directory";
import { handleGetDoctorSlots } from "./get-doctor-slots.http";

const tableName = requireEnv("TABLE_NAME");
const documentClient = getClient();

const dependencies = {
  getDoctorSlots: new GetDoctorSlotsUseCase(
    new DynamoDBBookingDirectory(documentClient, tableName),
    new AppointmentRepository(documentClient, tableName),
  ),
};

export const handler = (event: PublicApiGatewayEvent) =>
  handleGetDoctorSlots(event, dependencies);
