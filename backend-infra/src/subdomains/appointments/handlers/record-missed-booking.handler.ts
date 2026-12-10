import { getClient } from "../../../dynamodb/client";
import { requireEnv } from "../../../env";
import type { PublicApiGatewayEvent } from "../../../http/api-gateway";
import { BookingLink } from "../application/booking-link";
import { GetBookingClinicUseCase } from "../application/get-booking-clinic.usecase";
import { MissedBookingRecorder } from "../application/missed-booking-recorder";
import { RecordMissedBookingUseCase } from "../application/record-missed-booking.usecase";
import { DynamoDBAccountPlans } from "../infrastructure/persistence/dynamodb/account-plans";
import { AppointmentRepository } from "../infrastructure/persistence/dynamodb/appointment.repository";
import { DynamoDBBookingDirectory } from "../infrastructure/persistence/dynamodb/booking-directory";
import { DynamoDBMissedBookings } from "../infrastructure/persistence/dynamodb/missed-bookings";
import { handleRecordMissedBooking } from "./record-missed-booking.http";

const tableName = requireEnv("TABLE_NAME");
const documentClient = getClient();
const directory = new DynamoDBBookingDirectory(documentClient, tableName);

const dependencies = {
  recordMissedBooking: new RecordMissedBookingUseCase(
    directory,
    new GetBookingClinicUseCase(directory),
    new BookingLink(
      new DynamoDBAccountPlans(documentClient, tableName),
      new AppointmentRepository(documentClient, tableName),
    ),
    new MissedBookingRecorder(
      new DynamoDBMissedBookings(documentClient, tableName),
    ),
  ),
};

export const handler = (event: PublicApiGatewayEvent) =>
  handleRecordMissedBooking(event, dependencies);
