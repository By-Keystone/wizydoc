import type { AuthorizeRequestUseCase } from "../../../authorization/application/authorize-request.usecase";
import { handlePrivateRoute } from "../../../authorization/handlers/private-route";
import {
  type ApiGatewayResult,
  HTTP_STATUS,
  messageResponse,
  noStoreJsonResponse,
  type PrivateApiGatewayEvent,
} from "../../../http/api-gateway";
import type { GetScheduleUseCase } from "../application/get-schedule.usecase";
import { NOT_DOCTOR_IN_CLINIC, SCHEDULE_READ_FAILED } from "./http-messages";
import { clinicIdOf } from "../../../http/route-clinic";

export interface GetScheduleHttpDependencies {
  authorizeRequest: Pick<AuthorizeRequestUseCase, "execute">;
  getSchedule: Pick<GetScheduleUseCase, "execute">;
}

export const handleGetSchedule = (
  event: PrivateApiGatewayEvent,
  { authorizeRequest, getSchedule }: GetScheduleHttpDependencies,
): Promise<ApiGatewayResult> =>
  handlePrivateRoute(
    event,
    authorizeRequest,
    async (request) => {
      const result = await getSchedule.execute(request, clinicIdOf(event));
      if (result.kind === "not-doctor") {
        return messageResponse(HTTP_STATUS.FORBIDDEN, NOT_DOCTOR_IN_CLINIC);
      }
      return noStoreJsonResponse({ weeklySchedule: result.weeklySchedule });
    },
    SCHEDULE_READ_FAILED,
  );
