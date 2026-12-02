import { redirect } from "next/navigation";
import { isServerlessBackend } from "@/lib/backend";
import { getMe } from "@/lib/auth/me";
import { getSession } from "@/lib/auth/session";
import { getActiveResource } from "@/lib/auth/guards";
import { safeInternalPath } from "@/lib/auth/safe-internal-path";
import { LoginForm } from "./login-form";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{
    callbackUrl?: string;
    reset?: string;
    registered?: string;
  }>;
}) {
  const { callbackUrl, reset, registered } = await searchParams;
  const callback = safeInternalPath(callbackUrl);

  const serverless = isServerlessBackend();

  // Con `serverless` la sesión es la de Cognito: `/` decide si va al
  // onboarding o al panel.
  if (serverless && (await getMe())) redirect(callback ?? "/");

  const session = serverless ? null : await getSession();

  // Ya autenticado: no mostrar el formulario, redirigir a donde corresponda.
  if (session) {
    const { accountId } = session.user;

    if (!accountId) redirect("/onboarding");

    if (callback) redirect(callback);

    const { resourceId, resourceType } = await getActiveResource();

    if (resourceId && resourceType) {
      redirect(
        `/account/${accountId}/${resourceType.toLowerCase()}/${resourceId}`,
      );
    }

    redirect(`/account/${accountId}/select`);
  }

  return (
    <LoginForm
      serverless={serverless}
      callbackUrl={callbackUrl}
      passwordReset={reset === "ok"}
      accountCreated={registered === "ok"}
    />
  );
}
