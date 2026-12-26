import type { PrivateApiGatewayEvent } from "../../../http/api-gateway";
import { handleGetPatient } from "./get-patient.http";
import { buildPatientDependencies } from "./patients-dependencies";

const dependencies = buildPatientDependencies();

export const handler = (event: PrivateApiGatewayEvent) =>
  handleGetPatient(event, dependencies);
