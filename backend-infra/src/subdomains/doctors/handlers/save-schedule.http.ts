import type { AuthorizeRequestUseCase } from "../../../authorization/application/authorize-request.usecase";
import { handlePrivateRoute } from "../../../authorization/handlers/private-route";
import {
  type ApiGatewayResult,
  HTTP_STATUS,
  jsonResponse,
  messageResponse,
  type PrivateApiGatewayEvent,
  parseJsonBody,
} from "../../../http/api-gateway";
import { INVALID_REQUEST } from "../../../http/messages";
import {
  type SaveScheduleUseCase,
  saveScheduleInputSchema,
} from "../application/save-schedule.usecase";
import { NOT_DOCTOR_IN_CLINIC, SCHEDULE_FAILED } from "./http-messages";
import { clinicIdOf } from "../../../http/route-clinic";

export interface SaveScheduleHttpDependencies {
  authorizeRequest: Pick<AuthorizeRequestUseCase, "execute">;
  saveSchedule: Pick<SaveScheduleUseCase, "execute">;
}

export const handleSaveSchedule = async (
  event: PrivateApiGatewayEvent,
  { authorizeRequest, saveSchedule }: SaveScheduleHttpDependencies,
): Promise<ApiGatewayResult> => {
  const parsed = saveScheduleInputSchema.safeParse(parseJsonBody(event.body));
  if (!parsed.success) {
    return messageResponse(
      HTTP_STATUS.BAD_REQUEST,
      parsed.error.issues[0]?.message ?? INVALID_REQUEST,
    );
  }

  return handlePrivateRoute(
    event,
    authorizeRequest,
    async (request) => {
      const result = await saveSchedule.execute(
        request,
        clinicIdOf(event),
        parsed.data.weeklySchedule,
      );
      if (result.kind === "not-doctor") {
        return messageResponse(HTTP_STATUS.FORBIDDEN, NOT_DOCTOR_IN_CLINIC);
      }
      return jsonResponse(HTTP_STATUS.OK, {
        weeklySchedule: result.weeklySchedule,
      });
    },
    SCHEDULE_FAILED,
  );
};
