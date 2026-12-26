import { clinicApi } from "@/lib/api/clinic";
import { serverlessClinicsApi } from "@/lib/api/clinics/serverless";
import { userMembershipsApi } from "@/lib/api/memberships";
import { serverlessMembershipsApi } from "@/lib/api/memberships/serverless";
import { specialtyApi } from "@/lib/api/specialty";
import { segmentId } from "@/lib/auth/load-workspace";
import { getMe } from "@/lib/auth/me";
import { isServerlessBackend } from "@/lib/backend";
import { UsersTable } from "./users-table";
import { UsersTopHeader } from "./users-top-header";

interface Props {
  clinicId: string;
}

export async function ClinicUsersView({ clinicId }: Props) {
  if (isServerlessBackend()) return ServerlessClinicUsersView({ clinicId });

  const clinicMembership =
    await userMembershipsApi.getMembershipForResource(clinicId);

  if (clinicMembership.resourceType !== "CLINIC") {
    throw new Error("El recurso no es una sede");
  }

  const organizationId = clinicMembership.parentOrganization.resourceId;

  const [users, specialties, me, organizationMembership] = await Promise.all([
    clinicApi.getClinicUsers(clinicId),
    specialtyApi.getOrganizationSpecialties(organizationId),
    getMe(),
    // Un ADMIN directo de la sede no tiene membership en la organización.
    userMembershipsApi
      .getMembershipForResource(organizationId)
      .catch(() => null),
  ]);

  const organizationName =
    organizationMembership?.resourceName ??
    clinicMembership.parentOrganization.name;

  // El api sólo deja editar al ADMIN de la organización o al dueño; un ADMIN
  // directo de la sede vería botones que responden 403.
  const canEditSpecialties =
    organizationMembership?.role === "ADMIN" || !!me?.isAccountOwner;

  return (
    <div>
      <UsersTopHeader
        organizationId={organizationId}
        organizationName={organizationName}
        clinics={[{ id: clinicId, name: clinicMembership.resourceName }]}
        fixedClinicId={clinicId}
        specialties={specialties}
        currentUserEmail={me?.email}
        subtitle={`Personas con acceso a ${clinicMembership.resourceName}.`}
      />
      <UsersTable
        users={users}
        currentUserEmail={me?.email}
        emptyMessage="Esta sede aún no tiene usuarios."
        specialtyEditing={
          canEditSpecialties
            ? {
                organizationId,
                organizationName,
                clinicId,
                clinicName: clinicMembership.resourceName,
                organizationSpecialties: specialties,
              }
            : undefined
        }
      />
    </div>
  );
}

// Con `serverless`: la lista de backend-infra, sin invitar ni editar
// especialidades hasta que backend-infra lo haga (D-3 y D-6 de
// docs/features/usuarios-serverless/plan.md).
async function ServerlessClinicUsersView({ clinicId }: Props) {
  // El segmento llega sin decodificar; el cliente lo vuelve a codificar.
  const id = segmentId(clinicId);
  const [found, users, me] = await Promise.all([
    // La misma lectura que el guard del layout: si dejó pasar, existe.
    serverlessMembershipsApi.forResource(id),
    serverlessClinicsApi.users(id),
    getMe(),
  ]);
  if (!found) throw new Error("Sin membership en la sede");
  if (found.membership.resourceType !== "CLINIC") {
    throw new Error("El recurso no es una sede");
  }
  const { membership } = found;

  return (
    <div>
      <UsersTopHeader
        organizationId={membership.parentOrganization.resourceId}
        organizationName={membership.parentOrganization.name}
        clinics={[{ id: clinicId, name: membership.resourceName }]}
        fixedClinicId={clinicId}
        specialties={[]}
        currentUserEmail={me?.email}
        subtitle={`Personas con acceso a ${membership.resourceName}.`}
        canInvite={false}
      />
      <UsersTable
        users={users}
        currentUserEmail={me?.email}
        emptyMessage="Esta sede aún no tiene usuarios."
      />
    </div>
  );
}
