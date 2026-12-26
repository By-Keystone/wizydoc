import { PlanFeatureNotice } from "@/components/common/plan-feature-notice";
import { isPlanFeatureError } from "@/lib/api/errors";
import { userMembershipsApi } from "@/lib/api/memberships";
import { serverlessMembershipsApi } from "@/lib/api/memberships/serverless";
import { patientsClient } from "@/lib/api/patients/client";
import type { PatientScope, PatientsPage } from "@/lib/api/patients/types";
import { decodeSegment } from "@/lib/auth/load-workspace";
import { isServerlessBackend } from "@/lib/backend";
import { PatientsBrowser } from "./patients-browser";

interface Props {
  scope: PatientScope;
  resourceId: string;
  patientsPath: string;
  scopeDescription: string;
}

async function loadFirstPage(
  scope: PatientScope,
  resourceId: string,
): Promise<PatientsPage | null> {
  try {
    return await patientsClient().getPatients(scope, { resourceId });
  } catch (error) {
    if (isPlanFeatureError(error)) return null;
    throw error;
  }
}

// Con `serverless`, la misma lectura que el guard del layout, compartida en el
// render (D-5 de docs/features/pacientes-serverless/plan.md). Si el guard dejó
// pasar, existe.
async function loadMembership(resourceId: string) {
  if (!isServerlessBackend()) {
    return userMembershipsApi.getMembershipForResource(resourceId);
  }
  const id = decodeSegment(resourceId);
  const found = id ? await serverlessMembershipsApi.forResource(id) : null;
  if (!found) throw new Error("Sin membership en el recurso");
  return found.membership;
}

export async function PatientsView({
  scope,
  resourceId,
  patientsPath,
  scopeDescription,
}: Props) {
  const [firstPage, membership] = await Promise.all([
    loadFirstPage(scope, resourceId),
    loadMembership(resourceId),
  ]);

  if (!firstPage) {
    return (
      <div>
        <h1 className="mb-6 text-2xl font-bold text-brand-teal-dark">
          Pacientes
        </h1>
        <PlanFeatureNotice plan="CONSULTORIO" />
      </div>
    );
  }

  return (
    <div>
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-brand-teal-dark">Pacientes</h1>
        <p className="mt-1 text-sm text-brand-gray">
          {scopeDescription} Los nuevos aparecen primero.
        </p>
      </div>
      <PatientsBrowser
        scope={scope}
        resourceId={resourceId}
        patientsPath={patientsPath}
        resourceType={membership.resourceType}
        resourceName={membership.resourceName}
        initialPage={firstPage}
      />
    </div>
  );
}
