import { Sidebar } from "@/components/common/sidebar";
import { AppProvider } from "@/context/app/app.context";
import { loadWorkspace } from "@/lib/auth/load-workspace";
import { isServerlessBackend } from "@/lib/backend";
import type { ReactNode } from "react";

export default async function OrganizationLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ accountId: string; resourceId: string }>;
}) {
  const { accountId, resourceId } = await params;

  const { user, membership } = await loadWorkspace({
    accountId,
    resourceId,
    resourceType: "organization",
  });

  return (
    <AppProvider membership={membership} user={user}>
      {/* En móvil se apila (barra superior sobre el contenido); a partir de
          `md` vuelve a ser sidebar + contenido en fila. `min-h-dvh` en vez de
          `min-h-screen` porque `100vh` incluye la franja que tapa la barra
          del navegador. */}
      <div className="flex min-h-dvh flex-col bg-gray-50 md:flex-row">
        <Sidebar serverless={isServerlessBackend()} />
        <main className="relative flex-1 p-4 sm:p-6 md:p-8">{children}</main>
      </div>
    </AppProvider>
  );
}
