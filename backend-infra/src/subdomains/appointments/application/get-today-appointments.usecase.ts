import type { ULID } from "ulid";
import type { AppointmentStatus } from "../domain/appointment.entity";
import { doctorDisplayName } from "../domain/doctor-name";
import { type ClinicViewer, clinicDayOf, visibleTo } from "./clinic-today";
import type {
  DoctorName,
  IBookingDirectory,
} from "./ports/booking-directory.port";
import type { ClinicDayPatient, IClinicDay } from "./ports/clinic-day.port";

export interface TodayAppointment {
  id: ULID;
  scheduledAt: string;
  time: string;
  durationMinutes: number;
  status: AppointmentStatus;
  specialty: string;
  doctor: { name: string; lastName: string; displayName: string };
  patient: ClinicDayPatient;
}

/** Lee una vez a cada persona, aunque tenga varias citas hoy. */
const readOnce = async <Value>(
  ids: ULID[],
  read: (id: ULID) => Promise<Value | undefined>,
): Promise<Map<ULID, Value | undefined>> => {
  const unique = [...new Set(ids)];
  const values = await Promise.all(unique.map(read));
  return new Map(unique.map((id, index) => [id, values[index]]));
};

// Un médico sin nombre no tumba la lista entera: su cita sale igual, como en
// el api de Railway, con el nombre vacío.
const doctorOf = (name: DoctorName | undefined): TodayAppointment["doctor"] =>
  name
    ? {
        name: name.givenName,
        lastName: name.familyName,
        displayName: doctorDisplayName(name),
      }
    : { name: "", lastName: "", displayName: "" };

/** La lista «Citas de hoy» de Inicio de la sede (docs/spec/clinic-today). */
export class GetTodayAppointmentsUseCase {
  constructor(
    private readonly clinicDay: Pick<
      IClinicDay,
      "findAppointments" | "findPatient"
    >,
    private readonly directory: Pick<IBookingDirectory, "findDoctorName">,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async execute(
    clinicId: ULID,
    viewer: ClinicViewer,
  ): Promise<TodayAppointment[]> {
    const { from, to } = clinicDayOf(this.now());
    const appointments = visibleTo(
      viewer,
      await this.clinicDay.findAppointments(clinicId, from, to),
    );
    const [patients, doctors] = await Promise.all([
      readOnce(
        appointments.map(({ patientId }) => patientId),
        (id) => this.clinicDay.findPatient(id),
      ),
      readOnce(
        appointments.map(({ doctorUserId }) => doctorUserId),
        (id) => this.directory.findDoctorName(id),
      ),
    ]);

    return appointments.map((appointment) => {
      const patient = patients.get(appointment.patientId);
      // La reserva crea la cita y la ficha en la misma transacción: sin
      // ficha, es un dato roto.
      if (!patient) throw new Error("Falta el paciente de una cita");
      return {
        id: appointment.id,
        scheduledAt: appointment.scheduledAt.toISOString(),
        time: appointment.wallTime,
        durationMinutes: appointment.durationMinutes,
        status: appointment.status,
        specialty: appointment.specialty,
        doctor: doctorOf(doctors.get(appointment.doctorUserId)),
        patient,
      };
    });
  }
}
