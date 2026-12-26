import type { ULID } from "ulid";
import type { AuthorizeRequestUseCase } from "../../../authorization/application/authorize-request.usecase";
import { RESOURCE_NOT_FOUND } from "../../../authorization/handlers/http-messages";
import { handlePrivateRoute } from "../../../authorization/handlers/private-route";
import {
  type ApiGatewayResult,
  HTTP_STATUS,
  messageResponse,
  noStoreJsonResponse,
  type PrivateApiGatewayEvent,
} from "../../../http/api-gateway";
import type { GetPatientUseCase } from "../application/get-patient.usecase";
import { scopeOfResource } from "../application/patient-scope";
import { PATIENT_FAILED, PATIENT_RECORD_NOT_IN_PLAN } from "./http-messages";

export interface GetPatientHttpDependencies {
  authorizeRequest: Pick<AuthorizeRequestUseCase, "execute">;
  getPatient: Pick<GetPatientUseCase, "execute">;
  /** El de la policy de la ruta: la misma Lambda sirve a una sede o a una organización. */
  resourceType: "CLINIC" | "ORGANIZATION";
}

export const handleGetPatient = (
  event: PrivateApiGatewayEvent,
  { authorizeRequest, getPatient, resourceType }: GetPatientHttpDependencies,
): Promise<ApiGatewayResult> =>
  handlePrivateRoute(
    event,
    authorizeRequest,
    async ({ membership }) => {
      if (!membership) throw new Error("La policy no resolvió la membership");
      const result = await getPatient.execute({
        accountId: membership.accountId,
        scope: scopeOfResource(
          resourceType,
          (event.pathParameters?.resourceId ?? "") as ULID,
        ),
        patientId: event.pathParameters?.patientId ?? "",
      });
      switch (result.kind) {
        case "not-in-plan":
          return messageResponse(
            HTTP_STATUS.PAYMENT_REQUIRED,
            PATIENT_RECORD_NOT_IN_PLAN,
          );
        case "not-found":
          return messageResponse(HTTP_STATUS.NOT_FOUND, RESOURCE_NOT_FOUND);
        case "found":
          return noStoreJsonResponse({ data: result.detail });
      }
    },
    PATIENT_FAILED,
  );
