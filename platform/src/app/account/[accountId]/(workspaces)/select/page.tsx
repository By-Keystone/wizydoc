import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { MembershipsList } from "@/components/account/select-membership/memberships-list";
import { TopHeader } from "@/components/account/select-membership/top-header";
import { type Membership, userMembershipsApi } from "@/lib/api/memberships";
import { serverlessMembershipsApi } from "@/lib/api/memberships/serverless";
import { getMe, type Me } from "@/lib/auth/me";
import { getOnboardingMode } from "@/lib/auth/onboarding-mode";
import { isServerlessBackend } from "@/lib/backend";
import { SWITCH_WORKSPACE_PARAM } from "@/lib/auth/workspace-paths";

export const metadata: Metadata = { title: "Elige dónde entrar" };

interface Props {
  searchParams: Promise<Record<string, string | undefined>>;
}

export default async function SelectPage({ searchParams }: Props) {
  if ((await getOnboardingMode()) === "finish-clinic") redirect("/onboarding");

  const isSwitching =
    (await searchParams)[SWITCH_WORKSPACE_PARAM] !== undefined;

  const [me, memberships] = isServerlessBackend()
    ? await loadServerless()
    : await Promise.all([getMe(), userMembershipsApi.getUserMemberships()]);

  const clinics = memberships.flatMap((membership) => membership.clinics);

  if (me?.accountId && !isSwitching && clinics.length === 1) {
    redirect(
      `/account/${me.accountId}/clinic/${clinics[0].resourceId}/dashboard`,
    );
  }

  const canCreateOrganization = memberships.some(
    (membership) => membership.membership?.role === "ADMIN",
  );

  return (
    <div className="px-8 py-4 flex flex-col">
      <TopHeader canCreateOrganization={canCreateOrganization} />
      <MembershipsList memberships={memberships} />
    </div>
  );
}

// Con `serverless` la respuesta no trae la cuenta y se toma de la sesión, así
// que va después de `getMe()`. Sin sesión no se piden: el layout ya redirige
// a `/login`.
async function loadServerless(): Promise<[Me | null, Membership[]]> {
  const me = await getMe();
  if (!me) return [null, []];
  return [me, await serverlessMembershipsApi.list(me.accountId)];
}
