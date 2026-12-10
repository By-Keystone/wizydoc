"use server";

import { serverlessBookingApi } from "@/lib/api/booking/serverless";
import { doFetchJson } from "@/lib/api/fetch";
import type { DoctorSlots } from "@/lib/api/doctor-profile/types";
import { isServerlessBackend } from "@/lib/backend";

/**
 * Horarios libres de un doctor entre dos fechas (ambas inclusive). El wizard la
 * llama cada vez que el paciente cambia de semana, para que los huecos ya
 * reservados no lleguen a mostrarse. Con `serverless` son del médico en la
 * sede, y `doctorProfileId` es su usuario.
 */
export async function getDoctorSlotsAction(
  doctorProfileId: string,
  from: string,
  to: string,
  clinicId?: string,
): Promise<DoctorSlots> {
  if (isServerlessBackend()) {
    if (!clinicId) throw new Error("Falta la sede para leer los horarios");
    return serverlessBookingApi.slots(clinicId, doctorProfileId, from, to);
  }

  const search = new URLSearchParams({ from, to });

  return doFetchJson(
    `/doctor-profile/${doctorProfileId}/slots?${search.toString()}`,
    { cache: "no-store" },
  );
}
