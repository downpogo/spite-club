import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Navigate } from "@tanstack/react-router";
import { useState } from "react";
import { AppShell } from "@/components/challenges/app-shell";
import { ChallengeCard, LoadingChallengeCards } from "@/components/challenges/challenge-card";
import { CheckInConfetti } from "@/components/challenges/check-in-confetti";
import { CheckInDialog } from "@/components/challenges/check-in-dialog";
import { CreateChallengeDialog } from "@/components/challenges/create-challenge-dialog";
import { EmptyChallenges } from "@/components/challenges/empty-challenges";
import { RequestError } from "@/components/challenges/request-error";
import { ClubButton } from "@/components/ui/club-button";
import { useFailureToast } from "@/components/ui/toast";
import { challengeListQuery, loadChallengeViewer, viewerQuery } from "@/lib/challenge-queries";
import type { ChallengeCardData } from "@/lib/challenge-validation";

export const Route = createFileRoute("/challenges/")({
  head: () => ({ meta: [{ title: "Challenges — Spite Club" }] }),
  headers: () => ({ "Cache-Control": "private, no-store" }),
  loader: async ({ context: { queryClient } }) => {
    if (await loadChallengeViewer(queryClient)) {
      await queryClient.prefetchQuery(challengeListQuery);
    }
  },
  component: ChallengesPage,
});

function ChallengesPage() {
  const [createOpen, setCreateOpen] = useState(false);
  const [createdId, setCreatedId] = useState<string>();
  const [checkInChallenge, setCheckInChallenge] = useState<ChallengeCardData | null>(null);
  const [confettiKey, setConfettiKey] = useState(0);
  const viewer = useQuery(viewerQuery);
  const challenges = useQuery({
    ...challengeListQuery,
    enabled: Boolean(viewer.data),
  });

  useFailureToast(challenges.error, "We could not load Challenges. Please try again.");
  useFailureToast(viewer.error, "We could not load your account. Please try again.");

  if (viewer.data === null) {
    return <Navigate to="/" search={{ error: undefined }} replace />;
  }

  const isAdmin = viewer.data?.role === "admin";
  const isEmpty = challenges.data?.length === 0;

  return (
    <AppShell userName={viewer.data?.name ?? ""} userImage={viewer.data?.image}>
      {isEmpty ? (
        <div className="club-content empty-challenges-content">
          <EmptyChallenges isAdmin={isAdmin} onCreate={() => setCreateOpen(true)} />
        </div>
      ) : (
        <section className="club-content" aria-labelledby="challenges-title">
          <div className="challenges-heading">
            <h1 id="challenges-title">CHALLENGES</h1>
            {isAdmin && (
              <ClubButton onClick={() => setCreateOpen(true)}>Create challenge</ClubButton>
            )}
          </div>
          {viewer.isError && !viewer.data ? (
            <RequestError
              message="We could not load your account. Please try again."
              isRetrying={viewer.isFetching}
              onRetry={() => void viewer.refetch()}
            />
          ) : viewer.isPending || challenges.isPending ? (
            <LoadingChallengeCards />
          ) : challenges.isError && !challenges.data ? (
            <RequestError
              message="We could not load Challenges. Please try again."
              isRetrying={challenges.isFetching}
              onRetry={() => void challenges.refetch()}
            />
          ) : (
            <div className="challenge-grid">
              {challenges.data.map((challenge) => (
                <ChallengeCard
                  key={challenge.id}
                  challenge={challenge}
                  isNew={createdId === challenge.id}
                  onCheckIn={() => setCheckInChallenge(challenge)}
                />
              ))}
            </div>
          )}
        </section>
      )}
      {isAdmin && (
        <CreateChallengeDialog
          open={createOpen}
          onClose={(id) => {
            setCreatedId(id);
            setCreateOpen(false);
          }}
        />
      )}
      {checkInChallenge && (
        <CheckInDialog
          challenge={checkInChallenge}
          open
          onClose={() => setCheckInChallenge(null)}
          onCheckedIn={() => setConfettiKey(Date.now())}
        />
      )}
      {confettiKey > 0 && <CheckInConfetti key={confettiKey} onDone={() => setConfettiKey(0)} />}
    </AppShell>
  );
}
