import "server-only";

import type { CreateAppointmentInput } from "@/lib/api/appointments/types";
import { backendFetch } from "@/lib/api/backend/fetch";
import { ApiError } from "@/lib/api/errors";
import type { BookingStatus, ClinicLocation } from "@/lib/api/clinic/types";
import type { DoctorSlots } from "@/lib/api/doctor-profile/types";
import type { ClinicDoctor } from "@/lib/api/doctors/types";
import z from "zod";

const bookingClinicSchema = z.object({
  clinic: z.object({ id: z.string(), name: z.string(), address: z.string() }),
  doctors: z.array(
    z.object({
      id: z.string(),
      displayName: z.string(),
      specialties: z.array(z.string()),
    }),
  ),
});

const slotsSchema = z.object({
  durationMinutes: z.number().int().positive(),
  days: z.record(z.string(), z.array(z.string())),
});

const statusSchema = z.object({
  isAcceptingBookings: z.boolean(),
  patientContact: z.string().nullable(),
});

// `encodeURIComponent` deja `.` y `..`, y `fetch` los resolvería como
// segmentos de la ruta: un id así no es de ninguna sede ni médico.
const segment = (id: string) => {
  if (id === "." || id === "..") {
    throw new ApiError(404, "No encontramos este consultorio.");
  }
  return encodeURIComponent(id);
};
const clinicPath = (clinicId: string) =>
  `/api/booking/clinics/${segment(clinicId)}`;

// Aparte del api de Railway: el portal con `BACKEND=serverless`
// (docs/features/portal-reservas-serverless/plan.md). Rutas públicas: sin
// sesión, con la clave de API del servidor de platform.
export const serverlessBookingApi = {
  /**
   * La sede y sus médicos, en la forma que ya usa el wizard: el médico se
   * identifica por su usuario y cada especialidad por su nombre (D-1).
   */
  clinic: async (
    clinicId: string,
  ): Promise<{ clinic: ClinicLocation; doctors: ClinicDoctor[] }> => {
    const response = await backendFetch(clinicPath(clinicId));
    const { clinic, doctors } = bookingClinicSchema.parse(
      await response.json(),
    );
    return {
      clinic: { name: clinic.name, address: clinic.address },
      doctors: doctors.map((doctor) => ({
        doctorProfileId: doctor.id,
        displayName: doctor.displayName,
        specialties: doctor.specialties.map((name) => ({ id: name, name })),
      })),
    };
  },
  /** Los horarios libres de un médico en la sede, `from` y `to` incluidos. */
  slots: async (
    clinicId: string,
    doctorUserId: string,
    from: string,
    to: string,
  ): Promise<DoctorSlots> => {
    const search = new URLSearchParams({ from, to });
    const response = await backendFetch(
      `${clinicPath(clinicId)}/doctors/${segment(doctorUserId)}/slots?${search.toString()}`,
    );
    return slotsSchema.parse(await response.json());
  },
  status: async (clinicId: string): Promise<BookingStatus> => {
    const response = await backendFetch(`${clinicPath(clinicId)}/status`);
    return statusSchema.parse(await response.json());
  },
  /** Reservar: la fecha y la hora van por separado, y el paciente aparte (D-3). */
  reserve: (input: CreateAppointmentInput, visitorId: string | undefined) => {
    const [date, time] = input.scheduledAt.split("T");
    return backendFetch("/api/booking/appointments", {
      method: "POST",
      body: {
        clinicId: input.clinicId,
        doctorUserId: input.doctorProfileId,
        specialty: input.specialty,
        date,
        time,
        patient: {
          name: input.patientName,
          lastName: input.patientLastName,
          phone: input.patientPhone,
          email: input.patientEmail,
          documentType: input.patientDocumentType,
          documentNumber: input.patientDocumentNumber,
          birthDate: input.patientBirthDate,
        },
        ...(visitorId && { visitorId }),
      },
    });
  },
  recordMissedBooking: (clinicId: string, visitorId: string) =>
    backendFetch(`${clinicPath(clinicId)}/missed-bookings`, {
      method: "POST",
      body: { visitorId },
    }),
};
