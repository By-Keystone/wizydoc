import "server-only";

import { ApiError } from "@/lib/api/errors";
import { scheduleApi } from "@/lib/api/schedule";
import { serverlessSpecialtiesApi } from "@/lib/api/specialties/serverless";
import { usersApi } from "@/lib/api/user";
import type {
  MyProfile,
  MyProfileClinic,
  MyProfileEditableClinic,
} from "@/lib/api/user/types";
import { serverlessMembershipsApi } from "@/lib/api/memberships/serverless";
import { getMe } from "@/lib/auth/me";
import { isServerlessBackend } from "@/lib/backend";
import { redirect } from "next/navigation";

const TREATMENT_PREFIX: Record<string, string> = { DR: "Dr.", DRA: "Dra." };
const GONE_STATUSES = new Set([403, 404]);

// Cada especialidad usa su nombre como id: la lista fija no tiene ids
// (docs/features/especialidades-serverless/plan.md, D-3).
const asSpecialties = (names: readonly string[]) =>
  names.map((name) => ({ id: name, name }));

/**
 * «Mi perfil»: del api viejo, o con `serverless` armado con `getMe`, las
 * memberships y, por cada sede donde atiende, sus especialidades y si tiene
 * horario (D-2 y D-3).
 */
export async function loadMyProfile(): Promise<MyProfile> {
  if (!isServerlessBackend()) return usersApi.getMyProfile();

  const me = await getMe();
  if (!me) redirect("/login");
  const [{ attendedClinics, adminOrganizations }, list] = await Promise.all([
    serverlessMembershipsApi.forProfile(),
    serverlessSpecialtiesApi.list(),
  ]);
  const sortedClinics = attendedClinics.toSorted(
    (a, b) =>
      a.organizationName.localeCompare(b.organizationName, "es") ||
      a.clinicName.localeCompare(b.clinicName, "es"),
  );
  const settled = await Promise.allSettled(
    sortedClinics.map(async (clinic) => {
      const mine = await serverlessSpecialtiesApi.mine(clinic.clinicId);
      // El horario sólo se muestra en las sedes que puede editar.
      const hasSchedule = mine.canEdit
        ? (await scheduleApi.getMine(clinic.clinicId)) !== null
        : false;
      return { clinic, mine, hasSchedule };
    }),
  );
  // Una sede donde ya no atiende (403) o que ya no existe (404) se omite: las
  // memberships pueden ir un paso atrás. Otro error rompe la página.
  const perClinic = settled.flatMap((result) => {
    if (result.status === "fulfilled") return [result.value];
    const { reason } = result;
    if (reason instanceof ApiError && GONE_STATUSES.has(reason.status)) {
      return [];
    }
    throw reason;
  });

  // Las sedes por organización y nombre, como el api viejo; las
  // especialidades, en el orden en que se guardaron (spec doctor-specialties).
  const clinics: MyProfileClinic[] = perClinic.map(({ clinic, mine }) => ({
    clinicId: clinic.clinicId,
    clinicName: clinic.clinicName,
    organizationName: clinic.organizationName,
    specialties: asSpecialties(mine.specialties),
  }));
  const editableClinics: MyProfileEditableClinic[] = perClinic
    .filter(({ mine }) => mine.canEdit)
    .map(({ clinic, mine, hasSchedule }) => ({
      clinicId: clinic.clinicId,
      clinicName: clinic.clinicName,
      organizationName: clinic.organizationName,
      organizationId: clinic.organizationId,
      specialties: asSpecialties(mine.specialties),
      // El médico es su usuario, como en el portal.
      doctorProfileId: me.id,
      hasSchedule,
    }));
  const fullName = [me.name, me.lastName].filter(Boolean).join(" ");
  const prefix = TREATMENT_PREFIX[me.treatment ?? ""];

  return {
    name: me.name,
    lastName: me.lastName,
    email: me.email,
    phone: me.phone ?? "",
    treatment:
      me.treatment === "DR" || me.treatment === "DRA" ? me.treatment : null,
    // Como lo ve el paciente: con el tratamiento, o sólo el nombre completo.
    doctorDisplayName:
      clinics.length > 0 ? (prefix ? `${prefix} ${fullName}` : fullName) : null,
    clinics,
    editableClinics,
    // Sin «Crear»: la lista es fija (D-3).
    organizations: adminOrganizations.map((organization) => ({
      ...organization,
      specialties: asSpecialties(list),
      canCreateSpecialties: false,
    })),
  };
}
