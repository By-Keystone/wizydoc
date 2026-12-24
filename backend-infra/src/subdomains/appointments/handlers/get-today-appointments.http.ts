import type { ULID } from "ulid";
import type { AuthorizeRequestUseCase } from "../../../authorization/application/authorize-request.usecase";
import { handlePrivateRoute } from "../../../authorization/handlers/private-route";
import {
  type ApiGatewayResult,
  noStoreJsonResponse,
  type PrivateApiGatewayEvent,
} from "../../../http/api-gateway";
import { clinicIdOf } from "../../../http/route-clinic";
import type { GetTodayAppointmentsUseCase } from "../application/get-today-appointments.usecase";
import { TODAY_APPOINTMENTS_FAILED } from "./http-messages";

export interface GetTodayAppointmentsHttpDependencies {
  authorizeRequest: Pick<AuthorizeRequestUseCase, "execute">;
  getTodayAppointments: Pick<GetTodayAppointmentsUseCase, "execute">;
}

export const handleGetTodayAppointments = (
  event: PrivateApiGatewayEvent,
  {
    authorizeRequest,
    getTodayAppointments,
  }: GetTodayAppointmentsHttpDependencies,
): Promise<ApiGatewayResult> =>
  handlePrivateRoute(
    event,
    authorizeRequest,
    // El rol es el que resolvió la policy: el mayor entre el de la sede y el
    // heredado de su organización.
    async ({ user, membership }) => {
      if (!membership) throw new Error("La policy no resolvió la membership");
      const appointments = await getTodayAppointments.execute(
        clinicIdOf(event) as ULID,
        { userId: user.id, role: membership.role },
      );
      return noStoreJsonResponse({ appointments });
    },
    TODAY_APPOINTMENTS_FAILED,
  );
