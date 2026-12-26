import type { ULID } from "ulid";
import type { AuthorizeRequestUseCase } from "../../../authorization/application/authorize-request.usecase";
import { RESOURCE_NOT_FOUND } from "../../../authorization/handlers/http-messages";
import { handlePrivateRoute } from "../../../authorization/handlers/private-route";
import {
  type ApiGatewayResult,
  HTTP_STATUS,
  messageResponse,
  noContentResponse,
  type PrivateApiGatewayEvent,
  parseJsonBody,
} from "../../../http/api-gateway";
import { scopeOfResource } from "../application/patient-scope";
import type { UpdatePatientUseCase } from "../application/update-patient.usecase";
import {
  HEALTH_DATA_FORBIDDEN,
  PATIENT_RECORD_NOT_IN_PLAN,
  PATIENT_UPDATE_FAILED,
} from "./http-messages";

export interface UpdatePatientHttpDependencies {
  authorizeRequest: Pick<AuthorizeRequestUseCase, "execute">;
  updatePatient: Pick<UpdatePatientUseCase, "execute">;
  /** El de la policy de la ruta: la misma Lambda sirve a una sede o a una organización. */
  resourceType: "CLINIC" | "ORGANIZATION";
}

export const handleUpdatePatient = (
  event: PrivateApiGatewayEvent,
  {
    authorizeRequest,
    updatePatient,
    resourceType,
  }: UpdatePatientHttpDependencies,
): Promise<ApiGatewayResult> =>
  handlePrivateRoute(
    event,
    authorizeRequest,
    async ({ user, membership }) => {
      if (!membership) throw new Error("La policy no resolvió la membership");
      const result = await updatePatient.execute({
        accountId: membership.accountId,
        role: membership.role,
        userId: user.id,
        scope: scopeOfResource(
          resourceType,
          (event.pathParameters?.resourceId ?? "") as ULID,
        ),
        patientId: event.pathParameters?.patientId ?? "",
        body: parseJsonBody(event.body),
      });
      switch (result.kind) {
        case "not-in-plan":
          return messageResponse(
            HTTP_STATUS.PAYMENT_REQUIRED,
            PATIENT_RECORD_NOT_IN_PLAN,
          );
        case "invalid":
          return messageResponse(HTTP_STATUS.BAD_REQUEST, result.message);
        case "not-found":
          return messageResponse(HTTP_STATUS.NOT_FOUND, RESOURCE_NOT_FOUND);
        case "health-data-forbidden":
          return messageResponse(HTTP_STATUS.FORBIDDEN, HEALTH_DATA_FORBIDDEN);
        case "updated":
          return noContentResponse();
      }
    },
    PATIENT_UPDATE_FAILED,
  );
