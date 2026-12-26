import type { PrivateApiGatewayEvent } from "../../../http/api-gateway";
import { buildUpdatePatientDependencies } from "./patients-dependencies";
import { handleUpdatePatient } from "./update-patient.http";

const dependencies = buildUpdatePatientDependencies();

export const handler = (event: PrivateApiGatewayEvent) =>
  handleUpdatePatient(event, dependencies);
