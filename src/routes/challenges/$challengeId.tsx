import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Navigate } from "@tanstack/react-router";
import { useState } from "react";
import { AppShell } from "@/components/challenges/app-shell";
import { ChallengeDetails } from "@/components/challenges/challenge-details";
import { CheckInConfetti } from "@/components/challenges/check-in-confetti";
import { CheckInDialog } from "@/components/challenges/check-in-dialog";
import { CheckInHistory } from "@/components/challenges/check-in-history";
import { RequestError } from "@/components/challenges/request-error";
import { useFailureToast, useToast } from "@/components/ui/toast";
import {
  challengeDetailsQuery,
  challengeListQuery,
  loadChallengeViewer,
  viewerQuery,
} from "@/lib/challenge-queries";
import { getChallengeDayStateForDate } from "@/lib/challenge-format";
import { joinChallenge } from "@/lib/challenges.functions";

export const Route = createFileRoute("/challenges/$challengeId")({
  validateSearch: (search): { participant?: string } =>
    typeof search.participant === "string" ? { participant: search.participant } : {},
  headers: () => ({ "Cache-Control": "private, no-store" }),
  loader: async ({ context: { queryClient }, params: { challengeId } }) => {
    if (await loadChallengeViewer(queryClient)) {
      await queryClient.prefetchQuery(challengeDetailsQuery(challengeId));
    }
  },
  component: ChallengeDetailsPage,
});

function ChallengeDetailsPage() {
  const { challengeId } = Route.useParams();
  const { participant } = Route.useSearch();
  const [checkInOpen, setCheckInOpen] = useState(false);
  const [confettiKey, setConfettiKey] = useState(0);
  const queryClient = useQueryClient();
  const toast = useToast();
  const viewer = useQuery(viewerQuery);
  const challenge = useQuery({
    ...challengeDetailsQuery(challengeId),
    enabled: Boolean(viewer.data),
  });
  const join = useMutation({
    networkMode: "always",
    mutationFn: () => joinChallenge({ data: { challengeId } }),
    onSuccess: ({ challengeId: joinedId, isJoined }) => {
      queryClient.setQueryData(challengeDetailsQuery(joinedId).queryKey, (current) => {
        if (!current) return current;
        const dayState = getChallengeDayStateForDate(
          current.startDate,
          current.durationDays,
          current.challengeDate,
        );
        return {
          ...current,
          isJoined,
          checkInStatus: dayState === "active" ? ("available" as const) : dayState,
        };
      });
      return queryClient.invalidateQueries({ queryKey: challengeListQuery.queryKey });
    },
    onError: () => {
      toast.error("We could not join the Challenge. Please try again.");
    },
  });

  useFailureToast(challenge.error, "We could not load this Challenge. Please try again.");
  useFailureToast(viewer.error, "We could not load your account. Please try again.");

  if (viewer.data === null) {
    return <Navigate to="/" search={{ error: undefined }} replace />;
  }

  return (
    <AppShell userName={viewer.data?.name ?? ""} userImage={viewer.data?.image}>
      {viewer.isError && !viewer.data ? (
        <div className="club-content">
          <RequestError
            message="We could not load your account. Please try again."
            isRetrying={viewer.isFetching}
            onRetry={() => void viewer.refetch()}
          />
        </div>
      ) : viewer.isPending || challenge.isPending ? (
        <output className="page-loading">Loading Challenge…</output>
      ) : challenge.isError && !challenge.data ? (
        <div className="club-content">
          <RequestError
            message="We could not load this Challenge. Please try again."
            isRetrying={challenge.isFetching}
            onRetry={() => void challenge.refetch()}
          />
        </div>
      ) : participant && challenge.data.isJoined ? (
        <CheckInHistory key={participant} challenge={challenge.data} participantId={participant} />
      ) : (
        <ChallengeDetails
          key={`${challengeId}:${challenge.data.isJoined}`}
          challenge={challenge.data}
          isJoining={join.isPending}
          onJoin={() => join.mutate()}
          onCheckIn={() => setCheckInOpen(true)}
        />
      )}
      {challenge.data && (
        <CheckInDialog
          challenge={challenge.data}
          open={checkInOpen}
          onClose={() => setCheckInOpen(false)}
          onCheckedIn={() => setConfettiKey(Date.now())}
        />
      )}
      {confettiKey > 0 && <CheckInConfetti key={confettiKey} onDone={() => setConfettiKey(0)} />}
    </AppShell>
  );
}
