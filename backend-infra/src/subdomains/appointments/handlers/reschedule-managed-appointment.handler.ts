import { SESv2Client } from "@aws-sdk/client-sesv2";
import { getClient } from "../../../dynamodb/client";
import { requireEnv } from "../../../env";
import type { ApiGatewayEvent } from "../../../http/api-gateway";
import { GetDoctorSlotsUseCase } from "../application/get-doctor-slots.usecase";
import { ManagedAppointmentViews } from "../application/get-managed-appointment.usecase";
import { ManagedAppointments } from "../application/managed-appointment";
import { RescheduleManagedAppointmentUseCase } from "../application/reschedule-managed-appointment.usecase";
import { DynamoDBAccountPlans } from "../infrastructure/persistence/dynamodb/account-plans";
import { AppointmentRepository } from "../infrastructure/persistence/dynamodb/appointment.repository";
import { SesSelfManagementEmails } from "../infrastructure/email/ses/self-management-emails";
import { DynamoDBBookingDirectory } from "../infrastructure/persistence/dynamodb/booking-directory";
import { DynamoDBOwnerContacts } from "../infrastructure/persistence/dynamodb/owner-contacts";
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
    directory,
    contacts: new DynamoDBOwnerContacts(documentClient, tableName),
    emails: new SesSelfManagementEmails(new SESv2Client({}), {
      fromAddress: requireEnv("EMAIL_FROM"),
      templates: {
        rescheduledPatient: requireEnv(
          "APPOINTMENT_RESCHEDULED_PATIENT_TEMPLATE",
        ),
        rescheduledDoctor: requireEnv(
          "APPOINTMENT_RESCHEDULED_DOCTOR_TEMPLATE",
        ),
      },
      frontendUrl: requireEnv("FRONTEND_URL"),
    }),
  }),
};

export const handler = (event: ApiGatewayEvent) =>
  handleRescheduleManagedAppointment(event, dependencies);
