import { getClient } from "../../../dynamodb/client";
import { requireEnv } from "../../../env";
import type { ApiGatewayEvent } from "../../../http/api-gateway";
import { GetDoctorSlotsUseCase } from "../application/get-doctor-slots.usecase";
import { ManagedAppointmentViews } from "../application/get-managed-appointment.usecase";
import { ManagedAppointments } from "../application/managed-appointment";
import { RescheduleManagedAppointmentUseCase } from "../application/reschedule-managed-appointment.usecase";
import { DynamoDBAccountPlans } from "../infrastructure/persistence/dynamodb/account-plans";
import { AppointmentRepository } from "../infrastructure/persistence/dynamodb/appointment.repository";
import { DynamoDBBookingDirectory } from "../infrastructure/persistence/dynamodb/booking-directory";
import { handleRescheduleManagedAppointment } from "./reschedule-managed-appointment.http";

const tableName = requireEnv("TABLE_NAME");
const documentClient = getClient();
const appointments = new AppointmentRepository(documentClient, tableName);
const directory = new DynamoDBBookingDirectory(documentClient, tableName);

const dependencies = {
  rescheduleManagedAppointment: new RescheduleManagedAppointmentUseCase({
    managed: new ManagedAppointments(
      appointments,
      new DynamoDBAccountPlans(documentClient, tableName),
    ),
    views: new ManagedAppointmentViews(directory),
    appointments,
    doctorSlots: new GetDoctorSlotsUseCase(directory, appointments),
  }),
};

export const handler = (event: ApiGatewayEvent) =>
  handleRescheduleManagedAppointment(event, dependencies);
