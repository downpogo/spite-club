import { Menu } from "@base-ui/react/menu";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { ChevronDown, LogOut } from "lucide-react";
import { type ReactNode, useState } from "react";
import { ParticipantAvatar } from "@/components/challenges/participant-avatar";
import { useFailureToast } from "@/components/ui/toast";
import { authClient } from "@/lib/auth-client";
import { viewerQuery } from "@/lib/challenge-queries";
import { TelegramDialog } from "./telegram-dialog";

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
  const [open, setOpen] = useState(false);
  const [manageTelegram, setManageTelegram] = useState(false);
  const client = useQueryClient();
  const viewer = useQuery(viewerQuery);
  const telegram = viewer.data?.telegram;
  const logout = useMutation({
    networkMode: "always",
    mutationFn: () => authClient.signOut({ fetchOptions: { throw: true } }),
    onSuccess: () => window.location.replace("/"),
    onError: () => setOpen(true),
  });
  const loggingOut = logout.isPending || logout.isSuccess;
  useFailureToast(logout.error, "Couldn’t log out. Please try again.");

  return (
    <>
      <Menu.Root open={open} onOpenChange={setOpen}>
        <Menu.Trigger className="club-user" disabled={loggingOut}>
          <ParticipantAvatar name={name} image={image} tone="profile" />
          <span className="club-user-name" aria-live="polite">
            {loggingOut ? "Logging out…" : name}
          </span>
          <ChevronDown aria-hidden="true" />
        </Menu.Trigger>
        <Menu.Portal>
          <Menu.Positioner align="end" className="z-50">
            <Menu.Popup className="account-menu">
              {telegram !== undefined && (
                <Menu.Item
                  className="account-action telegram-action"
                  onClick={() => setManageTelegram(true)}
                >
                  <span className="telegram-icon" aria-hidden="true" />
                  {telegram ? (
                    <>
                      Telegram <span className="telegram-status">Linked</span>
                    </>
                  ) : (
                    "Connect Telegram"
                  )}
                </Menu.Item>
              )}
              <Menu.Item className="account-action" onClick={() => logout.mutate()}>
                <LogOut aria-hidden="true" />
                Log out
              </Menu.Item>
            </Menu.Popup>
          </Menu.Positioner>
        </Menu.Portal>
      </Menu.Root>
      {manageTelegram && telegram !== undefined && (
        <TelegramDialog
          link={telegram}
          onChange={(link) =>
            client.setQueryData(viewerQuery.queryKey, (user) =>
              user ? { ...user, telegram: link } : user,
            )
          }
          onClose={() => {
            setManageTelegram(false);
            void client.invalidateQueries({ queryKey: viewerQuery.queryKey });
          }}
        />
      )}
    </>
  );
}
