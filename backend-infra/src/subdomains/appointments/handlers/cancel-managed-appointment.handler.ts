import { SESv2Client } from "@aws-sdk/client-sesv2";
import { getClient } from "../../../dynamodb/client";
import { requireEnv } from "../../../env";
import type { ApiGatewayEvent } from "../../../http/api-gateway";
import { CancelManagedAppointmentUseCase } from "../application/cancel-managed-appointment.usecase";
import { ManagedAppointmentViews } from "../application/get-managed-appointment.usecase";
import { ManagedAppointments } from "../application/managed-appointment";
import { SesSelfManagementEmails } from "../infrastructure/email/ses/self-management-emails";
import { DynamoDBAccountPlans } from "../infrastructure/persistence/dynamodb/account-plans";
import { AppointmentRepository } from "../infrastructure/persistence/dynamodb/appointment.repository";
import { DynamoDBBookingDirectory } from "../infrastructure/persistence/dynamodb/booking-directory";
import { DynamoDBOwnerContacts } from "../infrastructure/persistence/dynamodb/owner-contacts";
import { handleCancelManagedAppointment } from "./cancel-managed-appointment.http";

const tableName = requireEnv("TABLE_NAME");
const documentClient = getClient();
const appointments = new AppointmentRepository(documentClient, tableName);
const directory = new DynamoDBBookingDirectory(documentClient, tableName);

const dependencies = {
  cancelManagedAppointment: new CancelManagedAppointmentUseCase({
    managed: new ManagedAppointments(
      appointments,
      new DynamoDBAccountPlans(documentClient, tableName),
    ),
    views: new ManagedAppointmentViews(directory),
    appointments,
    directory,
    contacts: new DynamoDBOwnerContacts(documentClient, tableName),
    emails: new SesSelfManagementEmails(new SESv2Client({}), {
      fromAddress: requireEnv("EMAIL_FROM"),
      templates: {
        cancelledPatient: requireEnv("APPOINTMENT_CANCELLED_PATIENT_TEMPLATE"),
        cancelledDoctor: requireEnv("APPOINTMENT_CANCELLED_DOCTOR_TEMPLATE"),
      },
      frontendUrl: requireEnv("FRONTEND_URL"),
    }),
  }),
};

export const handler = (event: ApiGatewayEvent) =>
  handleCancelManagedAppointment(event, dependencies);
