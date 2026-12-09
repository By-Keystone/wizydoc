import type { Metadata } from "next";
import { MembershipRole } from "@/lib/utils";
import { StatisticsWrapper } from "@/components/app/dashboard/stats-wrapper";
import { OrganizationStats } from "@/components/app/dashboard/organization/stats";
import { userMembershipsApi } from "@/lib/api/memberships";
import { serverlessMembershipsApi } from "@/lib/api/memberships/serverless";
import { decodeSegment } from "@/lib/auth/load-workspace";
import { isServerlessBackend } from "@/lib/backend";

export const metadata: Metadata = { title: "Inicio" };

interface PageProps {
  params: Promise<{ resourceId: string }>;
}

export default async function DashboardPage({ params }: PageProps) {
  const { resourceId } = await params;
  const membership = isServerlessBackend()
    ? await loadServerlessMembership(resourceId)
    : await userMembershipsApi.getMembershipForResource(resourceId);

  return (
    <div>
      <StatisticsWrapper>
        {membership.role === MembershipRole.ADMIN && (
          <OrganizationStats resourceId={membership.resourceId} />
        )}
      </StatisticsWrapper>
    </div>
  );
}

// La misma lectura que el guard del layout, compartida en el render (D-1 de
// docs/features/inicio-organizacion/plan.md). Si el guard dejó pasar, existe.
async function loadServerlessMembership(resourceId: string) {
  // Con la misma regla que el guard, para que `cache` reciba la misma clave.
  const id = decodeSegment(resourceId);
  const found = id ? await serverlessMembershipsApi.forResource(id) : null;
  if (!found) throw new Error("Sin membership en la organización");
  return found.membership;
}
