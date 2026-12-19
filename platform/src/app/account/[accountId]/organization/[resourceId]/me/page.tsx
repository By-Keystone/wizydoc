import type { Metadata } from "next";
import { MyProfile } from "@/components/profile/my-profile";
import { isServerlessBackend } from "@/lib/backend";
import { loadMyProfile } from "@/lib/profile/load-my-profile";

export const metadata: Metadata = { title: "Mi perfil" };

interface Props {
  params: Promise<{ accountId: string }>;
}

export default async function MyProfilePage({ params }: Props) {
  const { accountId } = await params;
  const profile = await loadMyProfile();

  return (
    <div className="max-w-3xl">
      <MyProfile
        profile={profile}
        accountId={accountId}
        canChangePassword={!isServerlessBackend()}
      />
    </div>
  );
}
