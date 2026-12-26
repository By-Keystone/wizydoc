import type { ULID } from "ulid";
import type { AuthorizeRequestUseCase } from "../../../authorization/application/authorize-request.usecase";
import { handlePrivateRoute } from "../../../authorization/handlers/private-route";
import { RESOURCE_NOT_FOUND } from "../../../authorization/handlers/http-messages";
import {
  type ApiGatewayResult,
  HTTP_STATUS,
  messageResponse,
  noStoreJsonResponse,
  parseJsonBody,
  type PrivateApiGatewayEvent,
} from "../../../http/api-gateway";
import {
  type ListPatientsUseCase,
  listPatientsQuerySchema,
  type PatientScopeRequest,
  searchPatientsBodySchema,
} from "../application/list-patients.usecase";
import { PATIENT_RECORD_NOT_IN_PLAN, PATIENTS_FAILED } from "./http-messages";

export interface ListPatientsHttpDependencies {
  authorizeRequest: Pick<AuthorizeRequestUseCase, "execute">;
  listPatients: Pick<ListPatientsUseCase, "execute">;
  /** El de la policy de la ruta: la misma Lambda sirve a una sede o a una organización. */
  resourceType: "CLINIC" | "ORGANIZATION";
}

/** El recurso del camino; la policy ya comprobó que es un ULID y que es miembro. */
const scopeOf = (
  event: PrivateApiGatewayEvent,
  resourceType: ListPatientsHttpDependencies["resourceType"],
): PatientScopeRequest => {
  const resourceId = (event.pathParameters?.resourceId ?? "") as ULID;
  return resourceType === "CLINIC"
    ? { kind: "CLINIC", clinicId: resourceId }
    : { kind: "ORGANIZATION", organizationId: resourceId };
};

/**
 * La lista (`GET`, con `limit` y `from` en la consulta) o la búsqueda (`POST`,
 * con el término en el cuerpo para que no quede en los logs de acceso).
 */
const handlePatients =
  (readInput: (event: PrivateApiGatewayEvent) => unknown, isSearch: boolean) =>
  (
    event: PrivateApiGatewayEvent,
    {
      authorizeRequest,
      listPatients,
      resourceType,
    }: ListPatientsHttpDependencies,
  ): Promise<ApiGatewayResult> =>
    handlePrivateRoute(
      event,
      authorizeRequest,
      async ({ membership }) => {
        if (!membership) throw new Error("La policy no resolvió la membership");
        const parsed = (
          isSearch ? searchPatientsBodySchema : listPatientsQuerySchema
        ).safeParse(readInput(event));
        if (!parsed.success) {
          return messageResponse(
            HTTP_STATUS.BAD_REQUEST,
            parsed.error.issues[0].message,
          );
        }
        const result = await listPatients.execute({
          accountId: membership.accountId,
          scope: scopeOf(event, resourceType),
          limit: parsed.data.limit,
          from: parsed.data.from as ULID | undefined,
          search:
            "search" in parsed.data && typeof parsed.data.search === "string"
              ? parsed.data.search
              : undefined,
        });
        switch (result.kind) {
          // 402 y no 403: platform muestra la mejora de plan (PRODUCT.md,
          // «El plan se nota, no falla»).
          case "not-in-plan":
            return messageResponse(
              HTTP_STATUS.PAYMENT_REQUIRED,
              PATIENT_RECORD_NOT_IN_PLAN,
            );
          case "not-found":
            return messageResponse(HTTP_STATUS.NOT_FOUND, RESOURCE_NOT_FOUND);
          case "found":
            return noStoreJsonResponse({
              data: result.patients,
              hasMore: result.hasMore,
              nextFrom: result.nextFrom,
            });
        }
      },
      PATIENTS_FAILED,
    );

export const handleListPatients = handlePatients(
  (event) => event.queryStringParameters ?? {},
  false,
);

export const handleSearchPatients = handlePatients(
  (event) => parseJsonBody(event.body),
  true,
);
