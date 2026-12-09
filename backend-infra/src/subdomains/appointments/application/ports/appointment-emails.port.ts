export interface AppointmentConfirmation {
  to: string;
  patientName: string;
  doctorName: string;
  specialty: string;
  clinicName: string;
  clinicAddress: string;
  /** Ya en hora de Lima, para leer. */
  scheduledAt: string;
}

export interface IAppointmentEmails {
  sendConfirmation(confirmation: AppointmentConfirmation): Promise<void>;
}
