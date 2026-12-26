import { notFound } from "next/navigation";
import { manageApi } from "@/lib/api/appointments/manage";
import { AppointmentPortalView } from "./appointment-portal-view";

interface Props {
  params: Promise<{ token: string }>;
}

export default async function AppointmentManagePage({ params }: Props) {
  const { token } = await params;

  const appointment = await manageApi().getPortal(token);
  if (!appointment) notFound();

  return (
    <AppointmentPortalView token={token} initialAppointment={appointment} />
  );
}
