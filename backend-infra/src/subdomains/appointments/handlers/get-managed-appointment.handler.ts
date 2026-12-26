import { getClient } from "../../../dynamodb/client";
import { requireEnv } from "../../../env";
import type { ApiGatewayEvent } from "../../../http/api-gateway";
import {
  GetManagedAppointmentUseCase,
  ManagedAppointmentViews,
} from "../application/get-managed-appointment.usecase";
import { ManagedAppointments } from "../application/managed-appointment";
import { DynamoDBAccountPlans } from "../infrastructure/persistence/dynamodb/account-plans";
import { AppointmentRepository } from "../infrastructure/persistence/dynamodb/appointment.repository";
import { DynamoDBBookingDirectory } from "../infrastructure/persistence/dynamodb/booking-directory";
import { handleGetManagedAppointment } from "./get-managed-appointment.http";

const tableName = requireEnv("TABLE_NAME");
const documentClient = getClient();

const dependencies = {
  getManagedAppointment: new GetManagedAppointmentUseCase(
    new ManagedAppointments(
      new AppointmentRepository(documentClient, tableName),
      new DynamoDBAccountPlans(documentClient, tableName),
    ),
    new ManagedAppointmentViews(
      new DynamoDBBookingDirectory(documentClient, tableName),
    ),
  ),
};

export const handler = (event: ApiGatewayEvent) =>
  handleGetManagedAppointment(event, dependencies);
