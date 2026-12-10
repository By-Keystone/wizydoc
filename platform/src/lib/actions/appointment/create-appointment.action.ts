"use server";

import { serverlessBookingApi } from "@/lib/api/booking/serverless";
import { doFetchJson } from "@/lib/api/fetch";
import { isServerlessBackend } from "@/lib/backend";
import { bookingVisitorId, hasWizyDocSession } from "@/lib/booking-visitor";
import { toActionState } from "@/lib/actions/to-action-state";
import type { ActionState } from "@/lib/actions/types";
import type { CreateAppointmentInput } from "@/lib/api/appointments/types";

export async function createAppointmentAction(
  input: CreateAppointmentInput,
): Promise<ActionState> {
  try {
    if (isServerlessBackend()) {
      // Con el link cerrado, el backend cuenta la reserva perdida de este
      // visitante; la del personal no se cuenta (plan del portal, D-6).
      const visitorId = (await hasWizyDocSession())
        ? undefined
        : await bookingVisitorId();
      await serverlessBookingApi.reserve(input, visitorId);
      return { status: "success" };
    }
    await doFetchJson("/appointment", {
      method: "POST",
      body: JSON.stringify(input),
    });
    return { status: "success" };
  } catch (error) {
    return toActionState(error);
  }
}
