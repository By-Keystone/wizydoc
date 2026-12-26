import type {
  Appointment,
  AppointmentStatus,
} from "../domain/appointment.entity";
import { doctorDisplayName } from "../domain/doctor-name";
import {
  canCancel,
  type RescheduleBlock,
  rescheduleBlockedBy,
} from "../domain/self-management";
import type { ManagedAppointments } from "./managed-appointment";
import type { IBookingDirectory } from "./ports/booking-directory.port";

/**
 * Lo que muestra la página del link. Sin el nombre del paciente: la ficha
 * puede ser de otra persona con el mismo documento, y mostrarlo diría quién es
 * paciente de la sede (plan.md, «Sin el nombre del paciente»).
 */
export interface ManagedAppointmentView {
  status: AppointmentStatus;
  /** Para «Reservar otro horario»: es la del link de reservas, no un secreto. */
  clinicId: string;
  specialty: string;
  doctorName: string;
  clinicName: string;
  clinicAddress: string;
  date: string;
  time: string;
  durationMinutes: number;
  canCancel: boolean;
  rescheduleBlockedBy: RescheduleBlock | null;
}

/** Arma la vista de una cita ya abierta: la usan también cancelar y reprogramar. */
export class ManagedAppointmentViews {
  constructor(
    private readonly directory: Pick<
      IBookingDirectory,
      "findClinic" | "findDoctorName"
    >,
  ) {}

  /**
   * `undefined` si ya no está la sede: WizyDoc puede borrar a mano una sede o
   * sus citas falsas, y un link de esas citas tampoco sirve. Sin el nombre del
   * médico, la cita se ve igual, sin él.
   */
  async of(
    appointment: Appointment,
    now: Date,
  ): Promise<ManagedAppointmentView | undefined> {
    const [clinic, doctor] = await Promise.all([
      this.directory.findClinic(appointment.clinicId),
      this.directory.findDoctorName(appointment.doctorUserId),
    ]);
    if (!clinic) return undefined;
    return {
      status: appointment.status,
      clinicId: appointment.clinicId,
      specialty: appointment.specialty,
      doctorName: doctor ? doctorDisplayName(doctor) : "",
      clinicName: clinic.name,
      clinicAddress: clinic.address,
      date: appointment.wall.date,
      time: appointment.wall.time,
      durationMinutes: appointment.durationMinutes,
      canCancel: canCancel(appointment, now),
      rescheduleBlockedBy: rescheduleBlockedBy(appointment, now),
    };
  }
}

/** Ver la cita del link. */
export class GetManagedAppointmentUseCase {
  constructor(
    private readonly managed: Pick<ManagedAppointments, "open">,
    private readonly views: Pick<ManagedAppointmentViews, "of">,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async execute(token: unknown): Promise<ManagedAppointmentView | undefined> {
    const now = this.now();
    const appointment = await this.managed.open(token, now);
    return appointment && this.views.of(appointment, now);
  }
}
