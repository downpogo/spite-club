import { Menu } from "@base-ui/react/menu";
import { useMutation } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { ChevronDown, LogOut } from "lucide-react";
import type { ReactNode } from "react";
import { ParticipantAvatar } from "@/components/challenges/participant-avatar";
import { useFailureToast } from "@/components/ui/toast";
import { authClient } from "@/lib/auth-client";

export function AppShell({
  userName,
  userImage,
  children,
}: {
  userName: string;
  userImage?: string | null;
  children: ReactNode;
}) {
  return (
    <main className="club-app">
      <header className="club-header">
        <Link to="/challenges" className="club-brand" aria-label="Spite Club Challenges">
          <span className="club-wordmark">Spite Club</span>
        </Link>
        {userName && <AccountMenu name={userName} image={userImage} />}
      </header>
      {children}
    </main>
  );
}

function AccountMenu({ name, image }: { name: string; image?: string | null }) {
  const logout = useMutation({
    networkMode: "always",
    mutationFn: () => authClient.signOut({ fetchOptions: { throw: true } }),
    onSuccess: () => window.location.replace("/"),
  });
  useFailureToast(logout.error, "Couldn’t log out. Please try again.");

  return (
    <Menu.Root>
      <Menu.Trigger className="club-user" disabled={logout.isPending}>
        <ParticipantAvatar name={name} image={image} tone="profile" />
        <span className="club-user-name">{name}</span>
        <ChevronDown aria-hidden="true" />
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Positioner align="end" className="z-50">
          <Menu.Popup className="account-menu">
            <Menu.Item className="account-action" onClick={() => logout.mutate()}>
              <LogOut aria-hidden="true" />
              Log out
            </Menu.Item>
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}
