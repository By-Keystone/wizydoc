import type { PrivateApiGatewayEvent } from "../../../http/api-gateway";
import { handleSearchPatients } from "./list-patients.http";
import { buildPatientsDependencies } from "./patients-dependencies";

const dependencies = buildPatientsDependencies();

export const handler = (event: PrivateApiGatewayEvent) =>
  handleSearchPatients(event, dependencies);
