import type { Metadata } from "next";
import { cache } from "react";
import { BookingLinkStatus } from "@/components/app/dashboard/clinic/booking-link-status";
import { BookingUsageCard } from "@/components/app/dashboard/clinic/booking-usage-card";
import { FirstSteps } from "@/components/app/dashboard/clinic/first-steps";
import { ClinicStats } from "@/components/app/dashboard/clinic/stats";
import { TodayAppointments } from "@/components/app/dashboard/clinic/today-appointments";
import { CopyButton } from "@/components/app/dashboard/copy-button";
import { StatisticsWrapper } from "@/components/app/dashboard/stats-wrapper";
import { availabilityApi } from "@/lib/api/availability";
import { serverlessBookingApi } from "@/lib/api/booking/serverless";
import { clinicApi } from "@/lib/api/clinic";
import type { BookingUsage } from "@/lib/api/clinic/types";
import { serverlessClinicsApi } from "@/lib/api/clinics/serverless";
import { doctorsApi } from "@/lib/api/doctors";
import { ApiError } from "@/lib/api/errors";
import { userMembershipsApi } from "@/lib/api/memberships";
import { serverlessMembershipsApi } from "@/lib/api/memberships/serverless";
import { scheduleApi } from "@/lib/api/schedule";
import { serverlessSpecialtiesApi } from "@/lib/api/specialties/serverless";
import { usersApi } from "@/lib/api/user";
import { decodeSegment } from "@/lib/auth/load-workspace";
import { getMe } from "@/lib/auth/me";
import { isServerlessBackend } from "@/lib/backend";
import { MembershipRole } from "@/lib/utils";

export const metadata: Metadata = { title: "Inicio" };

interface Props {
  params: Promise<{ accountId: string; clinicId: string }>;
}

interface BookingSetupProps {
  accountId: string;
  clinicId: string;
  bookingUsage: Promise<BookingUsage | null>;
}

interface FirstStepsData {
  specialties: string[];
  hasSchedule: boolean;
  canEditSpecialties: boolean;
}

/**
 * La membership y, si atiende en la sede, su id de médico: el perfil de médico
 * con el api viejo, y su usuario con `serverless`, que es como el portal
 * identifica al médico (docs/features/inicio-sede-uso-mes/plan.md, D-1 y D-3).
 */
const loadMembership = cache(async (clinicId: string) => {
  if (!isServerlessBackend()) {
    const membership =
      await userMembershipsApi.getMembershipForResource(clinicId);
    const doctorId =
      membership.resourceType === "CLINIC" ? membership.doctorProfileId : null;
    return { membership, doctorId };
  }
  // La misma lectura que el guard del layout, compartida en el render. Si el
  // guard dejó pasar, existe.
  const id = decodeSegment(clinicId);
  const found = id ? await serverlessMembershipsApi.forResource(id) : null;
  if (!found) throw new Error("Sin membership en la sede");
  const doctorId = found.attends ? ((await getMe())?.id ?? null) : null;
  return { membership: found.membership, doctorId };
});

/**
 * El id de la sede como lo guarda el backend: el segmento llega codificado, y
 * el cliente serverless lo vuelve a codificar al armar la ruta.
 */
const segmentId = (clinicId: string) => decodeSegment(clinicId) ?? clinicId;

function logBookingSetupFailure(clinicId: string, error: unknown) {
  console.error("[clinic-dashboard] booking setup unavailable", {
    clinicId,
    errName: error instanceof Error ? error.name : "UnknownError",
    status: error instanceof ApiError ? error.status : undefined,
  });
}

async function loadDoctors(clinicId: string) {
  try {
    return isServerlessBackend()
      ? (await serverlessBookingApi.clinic(segmentId(clinicId))).doctors
      : await doctorsApi.getDoctorsByResourceId(clinicId);
  } catch (error) {
    logBookingSetupFailure(clinicId, error);
    return null;
  }
}

async function loadBookingStatus(clinicId: string) {
  try {
    return isServerlessBackend()
      ? await serverlessBookingApi.status(segmentId(clinicId))
      : await clinicApi.getBookingStatus(clinicId);
  } catch (error) {
    logBookingSetupFailure(clinicId, error);
    return null;
  }
}

async function loadBookingUsage(
  clinicId: string,
): Promise<BookingUsage | null> {
  try {
    const { membership } = await loadMembership(clinicId);
    if (membership.role !== MembershipRole.ADMIN) return null;
    return isServerlessBackend()
      ? await serverlessClinicsApi.bookingUsage(segmentId(clinicId))
      : await clinicApi.getBookingUsage(clinicId);
  } catch (error) {
    logBookingSetupFailure(clinicId, error);
    return null;
  }
}

async function loadServerlessFirstSteps(
  clinicId: string,
): Promise<FirstStepsData> {
  const id = segmentId(clinicId);
  const [{ specialties, canEdit }, schedule] = await Promise.all([
    serverlessSpecialtiesApi.mine(id),
    scheduleApi.getMine(id),
  ]);
  return {
    specialties,
    // `null` es que todavía no lo guardó.
    hasSchedule: (schedule?.length ?? 0) > 0,
    canEditSpecialties: canEdit,
  };
}

async function loadFirstSteps(
  clinicId: string,
): Promise<FirstStepsData | null> {
  try {
    // Si una de las dos lecturas falla, el respaldo de `CopyLinkOnly`: no una
    // guía a medias (docs/features/primeros-pasos-serverless/plan.md, D-2).
    if (isServerlessBackend()) return await loadServerlessFirstSteps(clinicId);
    const [profile, availability] = await Promise.all([
      usersApi.getMyProfile(),
      availabilityApi.getMyAvailability(clinicId),
    ]);
    const clinic = profile.clinics.find(
      (profileClinic) => profileClinic.clinicId === clinicId,
    );

    return {
      specialties: clinic?.specialties.map((specialty) => specialty.name) ?? [],
      hasSchedule: availability.length > 0,
      canEditSpecialties: profile.editableClinics.some(
        (editableClinic) => editableClinic.clinicId === clinicId,
      ),
    };
  } catch (error) {
    logBookingSetupFailure(clinicId, error);
    return null;
  }
}

function CopyLinkOnly({
  clinicId,
  usage,
}: {
  clinicId: string;
  usage: BookingUsage | null;
}) {
  return (
    <div className="mb-8 flex flex-col gap-4">
      <div>
        <CopyButton clinicId={clinicId} />
      </div>
      {usage && (
        <BookingUsageCard
          usage={usage}
          clinicId={clinicId}
          isClinicBookable={false}
          canEditPatientContact={!isServerlessBackend()}
        />
      )}
    </div>
  );
}

async function BookingSetup({
  accountId,
  clinicId,
  bookingUsage,
}: BookingSetupProps) {
  const [{ membership, doctorId }, doctors, bookingStatus, usage] =
    await Promise.all([
      loadMembership(clinicId),
      loadDoctors(clinicId),
      loadBookingStatus(clinicId),
      bookingUsage,
    ]);
  if (!doctors) return <CopyLinkOnly clinicId={clinicId} usage={usage} />;

  const isAttending = doctorId !== null;
  const isListed = doctors.some(
    (doctor) => doctor.doctorProfileId === doctorId,
  );
  const needsFirstSteps = isAttending && !isListed;
  const firstSteps = needsFirstSteps ? await loadFirstSteps(clinicId) : null;
  if (needsFirstSteps && !firstSteps) {
    return <CopyLinkOnly clinicId={clinicId} usage={usage} />;
  }

  const isClinicBookable = doctors.length > 0;
  const isAcceptingBookings = bookingStatus?.isAcceptingBookings ?? true;
  const isAdmin = membership.role === MembershipRole.ADMIN;

  return (
    <div className="mb-8 flex flex-col gap-4">
      {(isClinicBookable || !isAttending) && (
        <BookingLinkStatus
          accountId={accountId}
          clinicId={clinicId}
          clinicName={membership.resourceName}
          isBookable={isClinicBookable}
          isAcceptingBookings={isAcceptingBookings}
          canManageUsers={isAdmin}
          canChangePlan={isAdmin}
        />
      )}
      {firstSteps && (
        <FirstSteps
          accountId={accountId}
          clinicId={clinicId}
          clinicName={membership.resourceName}
          isClinicBookable={isClinicBookable}
          isAcceptingBookings={isAcceptingBookings}
          {...firstSteps}
        />
      )}
      {usage && (
        <BookingUsageCard
          usage={usage}
          clinicId={clinicId}
          isClinicBookable={isClinicBookable}
          canEditPatientContact={!isServerlessBackend()}
        />
      )}
    </div>
  );
}

export default async function ClinicDashboardPage({ params }: Props) {
  const { accountId, clinicId } = await params;
  const bookingUsage = loadBookingUsage(clinicId);
  const serverless = isServerlessBackend();

  return (
    <div>
      <StatisticsWrapper
        actions={
          <BookingSetup
            accountId={accountId}
            clinicId={clinicId}
            bookingUsage={bookingUsage}
          />
        }
      >
        {/* Las métricas y las citas de hoy llegan con sus bloques (D-4). */}
        {!serverless && (
          <ClinicStats resourceId={clinicId} bookingUsage={bookingUsage} />
        )}
      </StatisticsWrapper>

      {!serverless && <TodayAppointments resourceId={clinicId} />}
    </div>
  );
}
