import type { Metadata } from "next";
import { availabilityApi } from "@/lib/api/availability";
import { scheduleApi } from "@/lib/api/schedule";
import { decodeSegment } from "@/lib/auth/load-workspace";
import { isServerlessBackend } from "@/lib/backend";
import { AvailabilityEditor } from "@/components/clinic/availability/availability-editor";

export const metadata: Metadata = { title: "Mi disponibilidad" };

interface Props {
  params: Promise<{ clinicId: string }>;
}

export default async function AvailabilityPage({ params }: Props) {
  const { clinicId } = await params;

  // Con `serverless`, el horario de backend-infra; `null` (todavía no lo
  // guardó) es un horario vacío (docs/features/horario-serverless/plan.md, D-1).
  const blocks = isServerlessBackend()
    ? ((await scheduleApi.getMine(decodeSegment(clinicId) ?? clinicId)) ?? [])
    : await availabilityApi.getMyAvailability(clinicId);

  return <AvailabilityEditor initial={blocks} />;
}
