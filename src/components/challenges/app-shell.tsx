import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { ParticipantAvatar } from "@/components/challenges/participant-avatar";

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
        <div className="club-user">
          {userName && <ParticipantAvatar name={userName} image={userImage} tone="profile" />}
          <span>{userName}</span>
        </div>
      </header>
      {children}
    </main>
  );
}
