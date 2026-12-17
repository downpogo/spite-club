import { queryOptions, type QueryClient } from "@tanstack/react-query";
import { redirect } from "@tanstack/react-router";
import type { CheckInResponse } from "./challenge-validation";
import {
  getChallenge,
  getCheckInHistory,
  getStandings,
  getViewer,
  listChallenges,
} from "./challenges.functions";

const pageQueryDefaults = { staleTime: 30_000, networkMode: "always" } as const;

export const viewerQuery = queryOptions({
  ...pageQueryDefaults,
  queryKey: ["viewer"],
  queryFn: () => getViewer(),
});

export const challengeListQuery = queryOptions({
  ...pageQueryDefaults,
  queryKey: ["challenges"],
  queryFn: () => listChallenges(),
});

export function challengeDetailsQuery(challengeId: string) {
  return queryOptions({
    ...pageQueryDefaults,
    queryKey: [...challengeListQuery.queryKey, challengeId],
    queryFn: () => getChallenge({ data: { challengeId } }),
  });
}

export function standingsQuery(challengeId: string) {
  return queryOptions({
    ...pageQueryDefaults,
    queryKey: [...challengeDetailsQuery(challengeId).queryKey, "standings"],
    queryFn: () => getStandings({ data: { challengeId } }),
  });
}

export function historyQuery(challengeId: string, participantId: string) {
  return queryOptions({
    ...pageQueryDefaults,
    queryKey: [...standingsQuery(challengeId).queryKey, participantId],
    queryFn: () => getCheckInHistory({ data: { challengeId, participantId } }),
  });
}

export function recordCheckIn(queryClient: QueryClient, created: CheckInResponse) {
  void queryClient.invalidateQueries({ queryKey: standingsQuery(created.challengeId).queryKey });
  queryClient.setQueryData(challengeDetailsQuery(created.challengeId).queryKey, (current) =>
    current
      ? {
          ...current,
          challengeDate: created.challengeDate,
          checkInStatus: "checked_in" as const,
          checkedInAt: created.createdAt,
        }
      : current,
  );
  queryClient.setQueryData(challengeListQuery.queryKey, (current) =>
    current?.map((challenge) =>
      challenge.id === created.challengeId
        ? {
            ...challenge,
            challengeDate: created.challengeDate,
            checkInStatus: "checked_in" as const,
            checkedInAt: created.createdAt,
          }
        : challenge,
    ),
  );
}

export async function loadChallengeViewer(queryClient: QueryClient) {
  await queryClient.prefetchQuery(viewerQuery);
  const viewer = queryClient.getQueryData(viewerQuery.queryKey);
  if (viewer === null) {
    throw redirect({ to: "/", search: { error: undefined }, replace: true });
  }
  return viewer;
}
