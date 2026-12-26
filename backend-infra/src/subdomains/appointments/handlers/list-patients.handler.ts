import type { PrivateApiGatewayEvent } from "../../../http/api-gateway";
import { handleListPatients } from "./list-patients.http";
import { buildPatientsDependencies } from "./patients-dependencies";

const dependencies = buildPatientsDependencies();

export const handler = (event: PrivateApiGatewayEvent) =>
  handleListPatients(event, dependencies);
