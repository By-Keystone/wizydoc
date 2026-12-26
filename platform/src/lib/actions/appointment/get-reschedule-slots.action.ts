"use server";

import { manageApi } from "@/lib/api/appointments/manage";
import type { DoctorSlots } from "@/lib/api/doctor-profile/types";

export async function getRescheduleSlotsAction(
  token: string,
  from: string,
  to: string,
): Promise<DoctorSlots> {
  return manageApi().getRescheduleSlots(token, from, to);
}
