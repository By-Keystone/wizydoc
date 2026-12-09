import { organizationsApi } from "@/lib/api/organizations";
import { serverlessOrganizationsApi } from "@/lib/api/organizations/serverless";
import { isServerlessBackend } from "@/lib/backend";
import { StatCard } from "../statcard";
import { Building2, UserRound } from "lucide-react";

interface OrganizationStatsProps {
  resourceId: string;
}

export const OrganizationStats = async ({
  resourceId,
}: OrganizationStatsProps) => {
  const { clinicCount, doctorCount } = isServerlessBackend()
    ? await serverlessOrganizationsApi.summary(resourceId)
    : await loadApiCounts(resourceId);
  return (
    <>
      <StatCard icon={UserRound} label="Médicos" value={doctorCount} />

      <StatCard icon={Building2} label="Sedes" value={clinicCount} />
    </>
  );
};

async function loadApiCounts(resourceId: string) {
  const [{ clinicCount }, { doctorCount }] = await Promise.all([
    organizationsApi.getClinicCount(resourceId),
    organizationsApi.getDoctorCount(resourceId),
  ]);
  return { clinicCount, doctorCount };
}
