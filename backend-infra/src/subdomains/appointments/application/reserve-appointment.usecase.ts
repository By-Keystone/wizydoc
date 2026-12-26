import z from "zod";
import { errorName } from "../../../errors";
import { INVALID_REQUEST } from "../../../http/messages";
import {
  addDays,
  formatClinicDateTime,
  toWallTime,
  wallTimeSchema,
  wallTimeToInstant,
} from "../../../clinic-time";
import { doctorDisplayName } from "../domain/doctor-name";
import { maskName } from "../domain/masked-name";
import {
  accessTokenOf,
  createAccessSecret,
} from "../domain/appointment-access";
import { monthlyCapOf } from "../domain/monthly-cap";
import { includesSelfManagement } from "../domain/plan-features";
import { DOCUMENT_TYPES, documentNumberSchema } from "../domain/patient.entity";
import { patientPhoneSchema } from "../domain/patient-phone";
import { type VisitorId, visitorIdSchema } from "../domain/visitor-id";
import type { IAppointments } from "../domain/repository/appointment.repository";
import { freeSlotsOf, MAX_DAYS_AHEAD } from "../domain/slots";
import type { BookAppointmentUseCase } from "./book-appointment.usecase";
import type { IAccountPlans } from "./ports/account-plans.port";
import type { IAppointmentEmails } from "./ports/appointment-emails.port";
import type { IBookingDirectory } from "./ports/booking-directory.port";
import type { MissedBookingRecorder } from "./missed-booking-recorder";
import type { MonthlyCapNotifier } from "./monthly-cap-notifier";

export const BOOKING_OPTION_UNAVAILABLE =
  "Ese médico o especialidad ya no está disponible en esta sede. Recarga la página y vuelve a elegirlos.";
export const SLOT_UNAVAILABLE =
  "Ese horario ya no está disponible. Vuelve atrás y elige otro.";

const MAX_NAME_LENGTH = 80;
const MAX_EMAIL_LENGTH = 254;

const personName = (messages: { empty: string; tooLong: string }) =>
  z
    .string({ error: messages.empty })
    .overwrite((text) => text.trim().replace(/\s+/g, " "))
    .min(1, { error: messages.empty })
    .max(MAX_NAME_LENGTH, { error: messages.tooLong });

const INVALID_BIRTH_DATE = "Revisa tu fecha de nacimiento";

const noPriorIssues = ({ issues }: { issues: unknown[] }) =>
  issues.length === 0;

/**
 * La entrada del portal, con los mensajes que ve el paciente
 * (docs/spec/booking-reserve/spec.md). `today` es el día de la sede, para la
 * fecha de nacimiento.
 */
export const reserveAppointmentSchema = (today: string) =>
  z
    .object(
      {
        clinicId: z.ulid({ error: BOOKING_OPTION_UNAVAILABLE }),
        doctorUserId: z.ulid({ error: BOOKING_OPTION_UNAVAILABLE }),
        specialty: z.string({ error: BOOKING_OPTION_UNAVAILABLE }),
        // Para contar la reserva perdida si el link está cerrado
        // (docs/spec/booking-closed-link). Sólo sirve para contar: uno mal
        // formado (una cookie vieja) se ignora y no bloquea la reserva.
        visitorId: visitorIdSchema.optional().catch(undefined),
        date: z.string({ error: SLOT_UNAVAILABLE }),
        time: z.string({ error: SLOT_UNAVAILABLE }),
        patient: z.object(
          {
            name: personName({
              empty: "Escribe tu nombre",
              tooLong: "Tu nombre es demasiado largo",
            }),
            lastName: personName({
              empty: "Escribe tu apellido",
              tooLong: "Tu apellido es demasiado largo",
            }),
            phone: patientPhoneSchema,
            email: z
              .email({ error: "Correo inválido" })
              .max(MAX_EMAIL_LENGTH, { error: "Correo inválido" }),
            documentType: z.enum(DOCUMENT_TYPES, {
              error: "El tipo de documento no es válido",
            }),
            documentNumber: documentNumberSchema,
            birthDate: z.iso
              .date({ error: INVALID_BIRTH_DATE })
              .refine((date) => date <= today, { error: INVALID_BIRTH_DATE }),
          },
          { error: "Escribe tus datos" },
        ),
      },
      { error: INVALID_REQUEST },
    )
    // Una hora que no existe, o mal escrita, es entrada inválida (400).
    .refine(
      ({ date, time }) => wallTimeSchema.safeParse({ date, time }).success,
      { error: SLOT_UNAVAILABLE, path: ["date"], when: noPriorIssues },
    );

export type ReserveAppointmentInput = z.output<
  ReturnType<typeof reserveAppointmentSchema>
>;

export type ReserveAppointmentResult =
  | { kind: "booked" }
  | { kind: "option-unavailable" }
  | { kind: "slot-unavailable" }
  | { kind: "booking-closed" };

/**
 * Reservar desde el portal: la sede y el médico, el horario libre, la
 * reserva con el tope del plan y el correo al paciente
 * (docs/spec/booking-reserve/spec.md). La cuenta, la organización y el tope
 * se leen aquí, nunca del pedido.
 */
export class ReserveAppointmentUseCase {
  constructor(
    private readonly directory: IBookingDirectory,
    private readonly appointments: Pick<IAppointments, "findBlockingWallTimes">,
    private readonly plans: IAccountPlans,
    private readonly bookAppointment: Pick<BookAppointmentUseCase, "execute">,
    private readonly emails: IAppointmentEmails,
    private readonly missedBookings: Pick<
      MissedBookingRecorder,
      "recordUnderDailyLimit"
    >,
    private readonly capNotifier: Pick<
      MonthlyCapNotifier,
      "notifyAfterBooking"
    >,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async execute(
    input: ReserveAppointmentInput,
  ): Promise<ReserveAppointmentResult> {
    const wall = wallTimeSchema.safeParse({
      date: input.date,
      time: input.time,
    });
    if (!wall.success) return { kind: "slot-unavailable" };
    // Más allá de lo que ofrece el portal no hay horarios libres, como en el
    // api de Railway: sin esto, las fechas futuras no se acaban nunca.
    const today = toWallTime(this.now()).date;
    if (wall.data.date > addDays(today, MAX_DAYS_AHEAD)) {
      return { kind: "slot-unavailable" };
    }

    const [clinic, membership, schedule, name] = await Promise.all([
      this.directory.findClinic(input.clinicId),
      this.directory.findDoctorMembership(input.clinicId, input.doctorUserId),
      this.directory.findSchedule(input.clinicId, input.doctorUserId),
      this.directory.findDoctorName(input.doctorUserId),
    ]);
    if (
      !clinic ||
      !membership?.specialties.includes(input.specialty) ||
      !schedule ||
      !name
    ) {
      return { kind: "option-unavailable" };
    }

    // El horario tiene que estar entre los libres, con las reglas del portal.
    const { date } = wall.data;
    const taken = await this.appointments.findBlockingWallTimes(
      clinic.id,
      input.doctorUserId,
      wallTimeToInstant({ date, time: "00:00" }),
      wallTimeToInstant({ date: addDays(date, 1), time: "00:00" }),
    );
    const free = freeSlotsOf(
      date,
      schedule,
      new Set(taken.map((slot) => `${slot.date}T${slot.time}`)),
      toWallTime(this.now()),
    );
    if (!free.includes(wall.data.time)) return { kind: "slot-unavailable" };

    const plan = await this.plans.findPlan(clinic.accountId);
    if (!plan) throw new Error("La cuenta de la sede no tiene suscripción");
    // El link de autogestión, sólo en los planes que lo incluyen
    // (docs/spec/appointment-self-management).
    const access = includesSelfManagement(plan)
      ? createAccessSecret()
      : undefined;

    const result = await this.bookAppointment.execute({
      accountId: clinic.accountId,
      organizationId: clinic.organizationId,
      clinicId: clinic.id,
      doctorUserId: input.doctorUserId,
      specialty: input.specialty,
      wall: wall.data,
      patient: {
        name: input.patient.name,
        lastName: input.patient.lastName,
        document: {
          type: input.patient.documentType,
          number: input.patient.documentNumber,
        },
        phone: input.patient.phone,
        email: input.patient.email,
        birthDate: input.patient.birthDate,
      },
      monthlyCap: monthlyCapOf(plan),
      ...(access && {
        access: {
          secretHash: access.secretHash,
          contactEmail: input.patient.email,
        },
      }),
    });
    if (result.kind === "slot-taken") return { kind: "slot-unavailable" };
    if (result.kind === "cap-reached") {
      if (input.visitorId) {
        await this.recordMissedBooking(
          clinic.accountId,
          clinic.id,
          input.visitorId,
        );
      }
      return { kind: "booking-closed" };
    }

    // Con lo que se escribió, nunca con la ficha que ya existía: así nadie
    // averigua quién es paciente probando documentos. El nombre va
    // enmascarado, para que el correo no lleve un texto de quien reserva.
    try {
      await this.emails.sendConfirmation({
        to: input.patient.email,
        patientName: maskName(
          `${input.patient.name} ${input.patient.lastName}`,
        ),
        doctorName: doctorDisplayName(name),
        specialty: input.specialty,
        clinicName: clinic.name,
        clinicAddress: clinic.address,
        scheduledAt: formatClinicDateTime(result.appointment.scheduledAt),
        ...(access && {
          accessToken: accessTokenOf(result.appointment.id, access.secret),
        }),
      });
    } catch (error) {
      // La cita ya existe: un error haría que el paciente reintente y choque
      // con su propia reserva.
      console.error(
        "[reserve-appointment] falló el correo de confirmación:",
        errorName(error),
      );
    }
    // El aviso al dueño al 80 % o al tope (docs/spec/booking-cap-emails). La
    // cita ya existe: si falla, no cambia la respuesta ni se reintenta.
    try {
      await this.capNotifier.notifyAfterBooking({
        clinic,
        plan,
        bookingMonth: result.appointment.bookingMonth,
      });
    } catch (error) {
      console.error(
        "[reserve-appointment] falló el aviso del tope del mes:",
        errorName(error),
      );
    }
    return { kind: "booked" };
  }

  // Una reserva con el link cerrado también es una reserva perdida
  // (docs/spec/booking-closed-link). Si falla, la respuesta no cambia.
  private async recordMissedBooking(
    accountId: string,
    clinicId: string,
    visitorId: VisitorId,
  ) {
    try {
      await this.missedBookings.recordUnderDailyLimit(
        accountId,
        clinicId,
        visitorId,
      );
    } catch (error) {
      console.error(
        "[reserve-appointment] falló registrar la reserva perdida:",
        errorName(error),
      );
    }
  }
}
