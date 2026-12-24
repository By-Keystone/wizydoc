import "server-only";

import {
  ApiError,
  AuthExpiredError,
  NoMembershipError,
} from "@/lib/api/errors";
import { userMembershipsApi } from "@/lib/api/memberships";
import { serverlessMembershipsApi } from "@/lib/api/memberships/serverless";
import type { UserMembership } from "@/lib/api/memberships/types";
import { usersApi } from "@/lib/api/user";
import { isServerlessBackend } from "@/lib/backend";
import { redirect } from "next/navigation";
import { getMe, type Me } from "./me";
import { switchWorkspacePath } from "./workspace-paths";

interface Workspace {
  accountId: string;
  resourceId: string;
  resourceType: "clinic" | "organization";
}

const UNAUTHORIZED = 401;
const FORBIDDEN = 403;

export async function loadWorkspace(workspace: Workspace) {
  return isServerlessBackend()
    ? loadServerlessWorkspace(workspace)
    : loadApiWorkspace(workspace);
}

const loginPath = ({ accountId, resourceId, resourceType }: Workspace) =>
  `/login?${new URLSearchParams({
    callbackUrl: `/account/${accountId}/${resourceType}/${resourceId}`,
  })}`;

// Next entrega los parámetros de la ruta sin decodificar (`%40` por `@`) y el
// id del backend se compara tal cual. Un `%` mal formado no es de nadie.
export function decodeSegment(segment: string): string | null {
  try {
    return decodeURIComponent(segment);
  } catch {
    return null;
  }
}

/**
 * El id de un recurso como lo guarda el backend: el segmento llega
 * codificado, y el cliente serverless lo vuelve a codificar al armar la ruta.
 */
export const segmentId = (segment: string): string =>
  decodeSegment(segment) ?? segment;

/** D-1 a D-3 de docs/features/panel-guard/plan.md. */
async function loadServerlessWorkspace(
  workspace: Workspace,
): Promise<{ user: Me; membership: UserMembership }> {
  const { accountId, resourceId, resourceType } = workspace;
  const id = decodeSegment(resourceId);
  if (id === null) {
    const me = await getMe();
    redirect(switchWorkspacePath(me?.accountId ?? accountId));
  }

  // En paralelo: el usuario sólo hace falta para `doctorProfileId`.
  const [me, lookup] = await Promise.all([
    getMe(),
    serverlessMembershipsApi.forResource(id).then(
      (found) => ({ found }),
      (error: unknown) => ({ error }),
    ),
  ]);
  if (!me) redirect(loginPath(workspace));

  if ("error" in lookup) {
    const { error } = lookup;
    if (error instanceof ApiError && error.status === UNAUTHORIZED) {
      redirect(loginPath(workspace));
    }
    // La policy responde 403 si falta terminar el onboarding; cualquier otro
    // 403 se lanza para no rebotar entre el panel y `/onboarding`.
    if (
      error instanceof ApiError &&
      error.status === FORBIDDEN &&
      me.onboardingStep !== "COMPLETED"
    ) {
      redirect("/onboarding");
    }
    throw error;
  }

  // La URL se arma con la cuenta de la sesión: la lista sólo trae esa.
  const sessionAccountId = me.accountId ?? accountId;
  if (!lookup.found) redirect(switchWorkspacePath(sessionAccountId));

  const { attends } = lookup.found;
  // En backend-infra el médico es su usuario: no hay un perfil aparte (D-2).
  const membership: UserMembership =
    lookup.found.membership.resourceType === "CLINIC"
      ? {
          ...lookup.found.membership,
          doctorProfileId: attends ? me.id : null,
        }
      : lookup.found.membership;

  const membershipResourceType = membership.resourceType.toLowerCase();
  if (
    membershipResourceType !== resourceType ||
    sessionAccountId !== decodeSegment(accountId)
  ) {
    redirect(
      `/account/${sessionAccountId}/${membershipResourceType}/${resourceId}`,
    );
  }

  return { user: me, membership };
}

async function loadApiWorkspace({
  accountId,
  resourceId,
  resourceType,
}: Workspace) {
  try {
    const [user, membership] = await Promise.all([
      usersApi.getMe(),
      userMembershipsApi.getMembershipForResource(resourceId),
    ]);

    const membershipResourceType = membership.resourceType.toLowerCase();
    if (membershipResourceType !== resourceType) {
      redirect(`/account/${accountId}/${membershipResourceType}/${resourceId}`);
    }

    return { user, membership };
  } catch (error) {
    if (error instanceof AuthExpiredError) {
      const callbackUrl = `/account/${accountId}/${resourceType}/${resourceId}`;
      redirect(`/login?${new URLSearchParams({ callbackUrl })}`);
    }
    if (error instanceof NoMembershipError) {
      redirect(switchWorkspacePath(accountId));
    }

    throw error;
  }
}
