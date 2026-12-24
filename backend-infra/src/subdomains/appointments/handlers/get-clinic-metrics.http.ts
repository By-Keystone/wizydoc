import type { ULID } from "ulid";
import type { AuthorizeRequestUseCase } from "../../../authorization/application/authorize-request.usecase";
import { handlePrivateRoute } from "../../../authorization/handlers/private-route";
import {
  type ApiGatewayResult,
  HTTP_STATUS,
  messageResponse,
  noStoreJsonResponse,
  type PrivateApiGatewayEvent,
} from "../../../http/api-gateway";
import { clinicIdOf } from "../../../http/route-clinic";
import type { GetClinicMetricsUseCase } from "../application/get-clinic-metrics.usecase";
import {
  CLINIC_METRICS_FAILED,
  CLINIC_METRICS_NOT_IN_PLAN,
} from "./http-messages";

export interface GetClinicMetricsHttpDependencies {
  authorizeRequest: Pick<AuthorizeRequestUseCase, "execute">;
  getClinicMetrics: Pick<GetClinicMetricsUseCase, "execute">;
}

export const handleGetClinicMetrics = (
  event: PrivateApiGatewayEvent,
  { authorizeRequest, getClinicMetrics }: GetClinicMetricsHttpDependencies,
): Promise<ApiGatewayResult> =>
  handlePrivateRoute(
    event,
    authorizeRequest,
    async ({ user, membership }) => {
      if (!membership) throw new Error("La policy no resolvió la membership");
      // La cuenta es la de la sede, que resolvió la policy: no un dato del
      // pedido.
      const result = await getClinicMetrics.execute(
        membership.accountId,
        clinicIdOf(event) as ULID,
        { userId: user.id, role: membership.role },
      );
      // 402 y no 403: platform muestra la mejora de plan, no un error
      // (PRODUCT.md, «El plan se nota, no falla»).
      return result.kind === "not-in-plan"
        ? messageResponse(
            HTTP_STATUS.PAYMENT_REQUIRED,
            CLINIC_METRICS_NOT_IN_PLAN,
          )
        : noStoreJsonResponse(result.metrics);
    },
    CLINIC_METRICS_FAILED,
  );
