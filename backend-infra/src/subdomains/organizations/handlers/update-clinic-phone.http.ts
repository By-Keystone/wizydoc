import type { ULID } from "ulid";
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
import { clinicIdOf } from "../../../http/route-clinic";
import { RESOURCE_NOT_FOUND } from "../../../authorization/handlers/http-messages";
import {
  clinicPhoneInputSchema,
  type UpdateClinicPhoneUseCase,
} from "../application/update-clinic-phone.usecase";
import { INVALID_CLINIC_PHONE } from "../domain/clinic-phone";
import { CLINIC_PHONE_SAVE_FAILED } from "./http-messages";

export interface UpdateClinicPhoneHttpDependencies {
  authorizeRequest: Pick<AuthorizeRequestUseCase, "execute">;
  updateClinicPhone: Pick<UpdateClinicPhoneUseCase, "execute">;
}

export const handleUpdateClinicPhone = async (
  event: PrivateApiGatewayEvent,
  { authorizeRequest, updateClinicPhone }: UpdateClinicPhoneHttpDependencies,
): Promise<ApiGatewayResult> => {
  const parsed = clinicPhoneInputSchema.safeParse(parseJsonBody(event.body));
  if (!parsed.success) {
    return messageResponse(HTTP_STATUS.BAD_REQUEST, INVALID_CLINIC_PHONE);
  }

  return handlePrivateRoute(
    event,
    authorizeRequest,
    // La policy exige `ADMIN` de la sede o de su organización.
    async ({ membership }) => {
      if (!membership) throw new Error("La policy no resolvió la membership");
      const result = await updateClinicPhone.execute(
        membership.accountId,
        clinicIdOf(event) as ULID,
        parsed.data.patientContact,
      );
      // Como el api de Railway: la sede desapareció entre la policy y la
      // escritura.
      return result.kind === "not-found"
        ? messageResponse(HTTP_STATUS.NOT_FOUND, RESOURCE_NOT_FOUND)
        : jsonResponse(HTTP_STATUS.OK, { patientContact: result.phone });
    },
    CLINIC_PHONE_SAVE_FAILED,
  );
};
