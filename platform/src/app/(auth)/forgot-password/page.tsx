import type { Metadata } from "next";
import { requestPasswordResetAction } from "@/lib/actions/session/password-reset.action";
import { isServerlessBackend } from "@/lib/backend";
import { ForgotPasswordForm } from "./forgot-password-form";

export const metadata: Metadata = {
  title: "Recupera tu contraseña",
  robots: { index: false, follow: false },
};

export default function ForgotPasswordPage() {
  return (
    <ForgotPasswordForm
      requestPasswordResetAction={
        isServerlessBackend() ? requestPasswordResetAction : undefined
      }
    />
  );
}
