import type { Metadata } from "next";
import { Users } from "lucide-react";
import { OrganizationUsersTable } from "@/components/organization/organization-users-table";
import { OrganizationUsersTopHeader } from "@/components/organization/users-top-header";
import { userMembershipsApi } from "@/lib/api/memberships";
import { serverlessMembershipsApi } from "@/lib/api/memberships/serverless";
import { serverlessOrganizationsApi } from "@/lib/api/organizations/serverless";
import { segmentId } from "@/lib/auth/load-workspace";
import { isServerlessBackend } from "@/lib/backend";
import { clinicApi } from "@/lib/api/clinic";
import { organizationsApi } from "@/lib/api/organizations";
import { specialtyApi } from "@/lib/api/specialty";
import type { Specialty } from "@/lib/api/specialty/types";
import { getMe } from "@/lib/auth/me";

export const metadata: Metadata = { title: "Usuarios" };

interface Props {
  params: Promise<{ accountId: string; resourceId: string }>;
}

export default async function OrganizationUsersPage({ params }: Props) {
  const { resourceId } = await params;
  const serverless = isServerlessBackend();

  const { users, me, membership, clinics, specialties } = serverless
    ? await loadServerless(resourceId)
    : await loadFromApi(resourceId);

  // Sin el botón de invitar (D-6 de docs/features/usuarios-serverless), el
  // aviso empujaría a algo que no existe.
  const isOnlyCurrentUser =
    !serverless && users.length === 1 && users[0].email === me?.email;

  return (
    <div>
      <OrganizationUsersTopHeader
        organizationId={resourceId}
        organizationName={membership.resourceName}
        clinics={clinics.map(({ id, name }) => ({ id, name }))}
        specialties={specialties}
        currentUserEmail={me?.email}
        canInvite={!serverless}
      />
      <OrganizationUsersTable
        users={users}
        currentUserEmail={me?.email}
        emptyMessage="Esta organización aún no tiene usuarios."
      />
      {isOnlyCurrentUser && (
        <div className="mt-4 flex flex-col items-center gap-3 rounded-xl border border-dashed border-gray-300 bg-white p-6 text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-brand-surface">
            <Users className="h-6 w-6 text-brand-teal" aria-hidden="true" />
          </div>
          <div>
            <h2 className="text-base font-semibold text-brand-teal-dark">
              Aún no has invitado a nadie a la organización
            </h2>
            <p className="mx-auto mt-1 max-w-md text-sm text-brand-gray">
              Invita a quien trabaje en todas las sedes, o asigna a cada médico
              las sedes donde atiende.
            </p>
          </div>
        </div>
      )}
    </div>
  );
}

async function loadFromApi(resourceId: string) {
  const [users, me, membership, clinics, specialties] = await Promise.all([
    organizationsApi.getOrganizationUsers(resourceId),
    getMe(),
    userMembershipsApi.getMembershipForResource(resourceId),
    clinicApi.getOrganizationClinics(resourceId),
    specialtyApi.getOrganizationSpecialties(resourceId),
  ]);
  return { users, me, membership, clinics, specialties };
}

// Con `serverless`, sin invitar todavía: el formulario no necesita las sedes
// ni las especialidades (D-6 de docs/features/usuarios-serverless/plan.md).
async function loadServerless(resourceId: string) {
  // El segmento llega sin decodificar; el cliente lo vuelve a codificar.
  const id = segmentId(resourceId);
  const [users, me, membership] = await Promise.all([
    serverlessOrganizationsApi.users(id),
    getMe(),
    loadServerlessMembership(id),
  ]);
  const clinics: { id: string; name: string }[] = [];
  const specialties: Specialty[] = [];
  return { users, me, membership, clinics, specialties };
}

// La misma lectura que el guard del layout, compartida en el render: si dejó
// pasar, existe.
async function loadServerlessMembership(organizationId: string) {
  const found = await serverlessMembershipsApi.forResource(organizationId);
  if (!found) throw new Error("Sin membership en la organización");
  return found.membership;
}
