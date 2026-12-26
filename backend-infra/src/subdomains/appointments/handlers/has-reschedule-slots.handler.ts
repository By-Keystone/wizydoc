import { getClient } from "../../../dynamodb/client";
import { requireEnv } from "../../../env";
import type { ApiGatewayEvent } from "../../../http/api-gateway";
import { GetDoctorSlotsUseCase } from "../application/get-doctor-slots.usecase";
import { GetRescheduleSlotsUseCase } from "../application/get-reschedule-slots.usecase";
import { ManagedAppointments } from "../application/managed-appointment";
import { DynamoDBAccountPlans } from "../infrastructure/persistence/dynamodb/account-plans";
import { AppointmentRepository } from "../infrastructure/persistence/dynamodb/appointment.repository";
import { DynamoDBBookingDirectory } from "../infrastructure/persistence/dynamodb/booking-directory";
import { handleHasRescheduleSlots } from "./reschedule-slots.http";

const tableName = requireEnv("TABLE_NAME");
const documentClient = getClient();
const appointments = new AppointmentRepository(documentClient, tableName);

const dependencies = {
  rescheduleSlots: new GetRescheduleSlotsUseCase(
    new ManagedAppointments(
      appointments,
      new DynamoDBAccountPlans(documentClient, tableName),
    ),
    new GetDoctorSlotsUseCase(
      new DynamoDBBookingDirectory(documentClient, tableName),
      appointments,
    ),
  ),
};

export const handler = (event: ApiGatewayEvent) =>
  handleHasRescheduleSlots(event, dependencies);
