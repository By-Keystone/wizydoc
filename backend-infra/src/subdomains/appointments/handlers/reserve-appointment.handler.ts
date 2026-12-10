import { SESv2Client } from "@aws-sdk/client-sesv2";
import { getClient } from "../../../dynamodb/client";
import { requireEnv } from "../../../env";
import type { ApiGatewayEvent } from "../../../http/api-gateway";
import { BookAppointmentUseCase } from "../application/book-appointment.usecase";
import { MissedBookingRecorder } from "../application/missed-booking-recorder";
import { MonthlyCapNotifier } from "../application/monthly-cap-notifier";
import { ReserveAppointmentUseCase } from "../application/reserve-appointment.usecase";
import { SesAppointmentEmails } from "../infrastructure/email/ses/appointment-emails";
import { DynamoDBOwnerContacts } from "../infrastructure/persistence/dynamodb/owner-contacts";
import { DynamoDBAccountPlans } from "../infrastructure/persistence/dynamodb/account-plans";
import { AppointmentRepository } from "../infrastructure/persistence/dynamodb/appointment.repository";
import { DynamoDBBookingDirectory } from "../infrastructure/persistence/dynamodb/booking-directory";
import { DynamoDBMissedBookings } from "../infrastructure/persistence/dynamodb/missed-bookings";
import { handleReserveAppointment } from "./reserve-appointment.http";

const tableName = requireEnv("TABLE_NAME");
const documentClient = getClient();
const appointments = new AppointmentRepository(documentClient, tableName);
const emails = new SesAppointmentEmails(new SESv2Client({}), {
  fromAddress: requireEnv("EMAIL_FROM"),
  confirmationTemplate: requireEnv("APPOINTMENT_CONFIRMED_TEMPLATE"),
  monthlyCapWarningTemplate: requireEnv("MONTHLY_CAP_WARNING_TEMPLATE"),
  monthlyCapReachedTemplate: requireEnv("MONTHLY_CAP_REACHED_TEMPLATE"),
  frontendUrl: requireEnv("FRONTEND_URL"),
});

const dependencies = {
  reserveAppointment: new ReserveAppointmentUseCase(
    new DynamoDBBookingDirectory(documentClient, tableName),
    appointments,
    new DynamoDBAccountPlans(documentClient, tableName),
    new BookAppointmentUseCase(appointments),
    emails,
    new MissedBookingRecorder(
      new DynamoDBMissedBookings(documentClient, tableName),
    ),
    new MonthlyCapNotifier(
      appointments,
      new DynamoDBOwnerContacts(documentClient, tableName),
      emails,
    ),
  ),
};

export const handler = (event: ApiGatewayEvent) =>
  handleReserveAppointment(event, dependencies);
