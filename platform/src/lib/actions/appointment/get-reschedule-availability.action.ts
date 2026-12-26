"use server";

import { toActionState } from "@/lib/actions/to-action-state";
import type { DataActionState } from "@/lib/actions/types";
import { manageApi } from "@/lib/api/appointments/manage";

export async function getRescheduleAvailabilityAction(
  token: string,
): Promise<DataActionState<boolean>> {
  try {
    const { hasSlots } = await manageApi().hasRescheduleSlots(token);
    return { status: "success", data: hasSlots };
  } catch (error) {
    return toActionState(error);
  }
}
