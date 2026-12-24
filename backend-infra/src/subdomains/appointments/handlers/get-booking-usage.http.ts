import type { ULID } from "ulid";
import type { AuthorizeRequestUseCase } from "../../../authorization/application/authorize-request.usecase";
import { handlePrivateRoute } from "../../../authorization/handlers/private-route";
import {
  type ApiGatewayResult,
  noStoreJsonResponse,
  type PrivateApiGatewayEvent,
} from "../../../http/api-gateway";
import { clinicIdOf } from "../../../http/route-clinic";
import type { GetBookingUsageUseCase } from "../application/get-booking-usage.usecase";
import { BOOKING_USAGE_FAILED } from "./http-messages";

export interface GetBookingUsageHttpDependencies {
  authorizeRequest: Pick<AuthorizeRequestUseCase, "execute">;
  getBookingUsage: Pick<GetBookingUsageUseCase, "execute">;
}

export const handleGetBookingUsage = (
  event: PrivateApiGatewayEvent,
  { authorizeRequest, getBookingUsage }: GetBookingUsageHttpDependencies,
): Promise<ApiGatewayResult> =>
  handlePrivateRoute(
    event,
    authorizeRequest,
    // La policy ya comprobó que la persona es `ADMIN` de la sede (o de su
    // organización): la cuenta es la de la sede, no un dato del pedido.
    async ({ membership }) => {
      if (!membership) throw new Error("La policy no resolvió la membership");
      return noStoreJsonResponse(
        await getBookingUsage.execute(
          membership.accountId,
          clinicIdOf(event) as ULID,
        ),
      );
    },
    BOOKING_USAGE_FAILED,
  );
