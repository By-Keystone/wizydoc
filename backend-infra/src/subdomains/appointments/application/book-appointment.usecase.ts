import type { ULID } from "ulid";
import type { WallTime } from "../../../clinic-time";
import {
  type Appointment,
  createAppointment,
} from "../domain/appointment.entity";
import {
  createPatient,
  type Patient,
  type PatientData,
} from "../domain/patient.entity";
import type { IAppointments } from "../domain/repository/appointment.repository";

// Sin esquema de Zod propio: la entrada ya llega validada por la ruta de la
// spec 3, que tiene sus mensajes. Lo que sostiene las garantías de esta spec
// (la hora de pared y el documento) lo validan sus value objects.
export interface BookAppointmentInput {
  accountId: ULID;
  organizationId: ULID;
  clinicId: ULID;
  doctorUserId: ULID;
  specialty: string;
  wall: WallTime;
  patient: PatientData;
  /** El tope del plan de la cuenta; `null` si no tiene. */
  monthlyCap: number | null;
  /** El link, si el plan incluye la autogestión: su hash y a qué correo va. */
  access?: { secretHash: string; contactEmail: string };
}

export type BookAppointmentResult =
  | { kind: "booked"; appointment: Appointment }
  | { kind: "slot-taken" }
  | { kind: "cap-reached" };

// El mes es de toda la cuenta: dos reservas a la vez en sedes distintas
// chocan. Se reintenta con una espera corta y al azar, para que no vuelvan a
// coincidir; si siguen chocando, es un error (500), no un horario tomado.
const MAX_ATTEMPTS = 3;
const MAX_RETRY_WAIT_MS = 100;

/**
 * Reservar (docs/spec/appointments-model/spec.md). Las validaciones de la
 * entrada y de la oferta del médico son de quien la llama.
 */
export class BookAppointmentUseCase {
  constructor(
    private readonly appointments: IAppointments,
    private readonly now: () => Date = () => new Date(),
    private readonly wait: (ms: number) => Promise<void> = (ms) =>
      new Promise((resolve) => setTimeout(resolve, ms)),
  ) {}

  async execute(input: BookAppointmentInput): Promise<BookAppointmentResult> {
    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
      const result = await this.attempt(input);
      if (result !== "conflict") return result;
      if (attempt < MAX_ATTEMPTS) {
        await this.wait(Math.random() * MAX_RETRY_WAIT_MS);
      }
    }
    throw new Error("La reserva chocó dos veces con otra simultánea");
  }

  private async attempt(
    input: BookAppointmentInput,
  ): Promise<BookAppointmentResult | "conflict"> {
    const now = this.now();
    // La ficha que ya existe no se toca: el portal es anónimo.
    const existingPatientId = await this.appointments.findPatientId(
      input.accountId,
      input.patient.document,
    );
    let patientId: ULID;
    let newPatient: Patient | undefined;
    if (existingPatientId) {
      patientId = existingPatientId;
    } else {
      newPatient = createPatient(input.accountId, input.patient, now);
      patientId = newPatient.id;
    }
    const appointment = createAppointment(
      {
        accountId: input.accountId,
        organizationId: input.organizationId,
        clinicId: input.clinicId,
        doctorUserId: input.doctorUserId,
        patientId,
        specialty: input.specialty,
        wall: input.wall,
        ...(input.access && {
          accessSecretHash: input.access.secretHash,
          contactEmail: input.access.contactEmail,
        }),
      },
      now,
    );

    const outcome = await this.appointments.book({
      appointment,
      document: input.patient.document,
      newPatient,
      monthlyCap: input.monthlyCap,
    });
    if (outcome === "booked") return { kind: "booked", appointment };
    if (outcome === "conflict") return "conflict";
    return { kind: outcome };
  }
}
