import { SESv2Client } from "@aws-sdk/client-sesv2";
import { getClient } from "../../../dynamodb/client";
import { requireEnv } from "../../../env";
import type { ApiGatewayEvent } from "../../../http/api-gateway";
import { BookAppointmentUseCase } from "../application/book-appointment.usecase";
import { MissedBookingRecorder } from "../application/missed-booking-recorder";
import { ReserveAppointmentUseCase } from "../application/reserve-appointment.usecase";
import { SesAppointmentEmails } from "../infrastructure/email/ses/appointment-emails";
import { DynamoDBAccountPlans } from "../infrastructure/persistence/dynamodb/account-plans";
import { AppointmentRepository } from "../infrastructure/persistence/dynamodb/appointment.repository";
import { DynamoDBBookingDirectory } from "../infrastructure/persistence/dynamodb/booking-directory";
import { DynamoDBMissedBookings } from "../infrastructure/persistence/dynamodb/missed-bookings";
import { handleReserveAppointment } from "./reserve-appointment.http";

const tableName = requireEnv("TABLE_NAME");
const documentClient = getClient();
const appointments = new AppointmentRepository(documentClient, tableName);

const dependencies = {
  reserveAppointment: new ReserveAppointmentUseCase(
    new DynamoDBBookingDirectory(documentClient, tableName),
    appointments,
    new DynamoDBAccountPlans(documentClient, tableName),
    new BookAppointmentUseCase(appointments),
    new SesAppointmentEmails(new SESv2Client({}), {
      fromAddress: requireEnv("EMAIL_FROM"),
      confirmationTemplate: requireEnv("APPOINTMENT_CONFIRMED_TEMPLATE"),
    }),
    new MissedBookingRecorder(
      new DynamoDBMissedBookings(documentClient, tableName),
    ),
  ),
};

export const handler = (event: ApiGatewayEvent) =>
  handleReserveAppointment(event, dependencies);
