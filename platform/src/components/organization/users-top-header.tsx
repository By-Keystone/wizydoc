"use client";

import { useState } from "react";
import { UserPlus } from "lucide-react";
import { Button } from "../ui/button";
import { InviteUserModal } from "@/components/clinic/invite-user/modal";
import type { Specialty } from "@/lib/api/specialty/types";

interface Props {
  organizationId: string;
  organizationName: string;
  clinics: { id: string; name: string }[];
  specialties: Specialty[];
  currentUserEmail?: string;
  /**
   * Sin invitar con `serverless`, hasta que backend-infra invite (D-6 de
   * docs/features/usuarios-serverless/plan.md).
   */
  canInvite?: boolean;
}

export const OrganizationUsersTopHeader = ({
  organizationId,
  organizationName,
  clinics,
  specialties,
  currentUserEmail,
  canInvite = true,
}: Props) => {
  const [inviteModalOpen, setInviteModalOpen] = useState(false);

  return (
    <div className="mb-6 flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0">
        <h1 className="text-2xl font-bold text-brand-teal-dark">Usuarios</h1>
        <p className="mt-1 text-sm text-brand-gray">
          Personas con acceso a {organizationName} o a alguna de sus sedes.
        </p>
      </div>
      {canInvite && (
        <>
          <Button onClick={() => setInviteModalOpen(true)}>
            <UserPlus className="mr-2 h-4 w-4" />
            Invitar usuario
          </Button>
          <InviteUserModal
            isOpen={inviteModalOpen}
            setIsOpen={setInviteModalOpen}
            organizationId={organizationId}
            organizationName={organizationName}
            clinics={clinics}
            specialties={specialties}
            currentUserEmail={currentUserEmail}
          />
        </>
      )}
    </div>
  );
};
