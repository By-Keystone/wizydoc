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
  type UpdateProfileUseCase,
  updateProfileInputSchema,
} from "../application/update-profile.usecase";
import { PERSONAL_DATA_FAILED } from "./http-messages";

export interface UpdateProfileHttpDependencies {
  authorizeRequest: Pick<AuthorizeRequestUseCase, "execute">;
  updateProfile: Pick<UpdateProfileUseCase, "execute">;
}

export const handleUpdateProfile = async (
  event: PrivateApiGatewayEvent,
  { authorizeRequest, updateProfile }: UpdateProfileHttpDependencies,
): Promise<ApiGatewayResult> => {
  // La entrada se valida antes de la sesión: un cuerpo inválido no cuesta una
  // lectura de la tabla.
  const parsed = updateProfileInputSchema.safeParse(parseJsonBody(event.body));
  if (!parsed.success) {
    return messageResponse(
      HTTP_STATUS.BAD_REQUEST,
      parsed.error.issues[0]?.message ?? INVALID_REQUEST,
    );
  }

  return handlePrivateRoute(
    event,
    authorizeRequest,
    async ({ user }) =>
      jsonResponse(
        HTTP_STATUS.OK,
        await updateProfile.execute(user.id, parsed.data),
      ),
    PERSONAL_DATA_FAILED,
  );
};
