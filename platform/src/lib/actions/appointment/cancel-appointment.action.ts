"use server";

import { toActionState } from "@/lib/actions/to-action-state";
import type { DataActionState } from "@/lib/actions/types";
import { manageApi } from "@/lib/api/appointments/manage";
import type {
  AppointmentPortal,
  CancellationReason,
} from "@/lib/api/appointments/types";

export async function cancelAppointmentAction(
  token: string,
  expectedScheduledAt: string,
  reason: CancellationReason,
): Promise<DataActionState<AppointmentPortal>> {
  try {
    const data = await manageApi().cancel(token, expectedScheduledAt, reason);
    return { status: "success", data };
  } catch (error) {
    return toActionState(error);
  }
}
