import type { PrivateApiGatewayEvent } from "../../../http/api-gateway";

// La sede del camino (`/api/clinics/{resourceId}/…`). La policy ya comprobó
// que es un ULID y que el usuario es miembro de ella antes de llegar aquí.
export const clinicIdOf = (event: PrivateApiGatewayEvent): string =>
  event.pathParameters?.resourceId ?? "";
