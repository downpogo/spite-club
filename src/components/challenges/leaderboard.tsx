import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { ParticipantAvatar } from "@/components/challenges/participant-avatar";
import { RequestError } from "@/components/challenges/request-error";
import { standingsQuery } from "@/lib/challenge-queries";
import type { ChallengeSummary } from "@/lib/challenge-validation";

function Score({ score }: { score: number }) {
  const [initial] = useState(score);
  return (
    <strong key={score} className={score !== initial ? "motion-fade" : undefined}>
      {score}
      <span className="sr-only"> check-ins</span>
    </strong>
  );
}

export function Leaderboard({ challenge }: { challenge: ChallengeSummary }) {
  const scores = useQuery(standingsQuery(challenge.id));
  if (scores.isPending) return <output>Loading leaderboard…</output>;
  if (!scores.data) {
    return (
      <RequestError
        message="We could not load the leaderboard."
        isRetrying={scores.isFetching}
        onRetry={() => void scores.refetch()}
      />
    );
  }

  return (
    <>
      <section className="club-list-panel" aria-label="Leaderboard">
        <div className="club-list-heading">
          <h2>Participants</h2>
          <span>Check-ins</span>
        </div>
        {scores.data.length === 0 && <p>No participants yet.</p>}
        {scores.data.map((person) => {
          const row = (
            <>
              <span className="standing-rank">
                <span className="sr-only">Rank </span>
                {person.rank}
              </span>
              <ParticipantAvatar name={person.name} image={person.image} />
              <span className="standing-name">{person.name}</span>
              <Score score={person.score} />
            </>
          );
          return challenge.isJoined ? (
            <Link
              key={person.id}
              className="standing"
              to="/challenges/$challengeId"
              params={{ challengeId: challenge.id }}
              search={{ participant: person.id }}
              viewTransition
            >
              {row}
            </Link>
          ) : (
            <div key={person.id} className="standing">
              {row}
            </div>
          );
        })}
      </section>
      {scores.data.length > 0 && (
        <p className="standings-hint">
          {challenge.isJoined
            ? "Select a participant to see their check-ins."
            : "Join this challenge to see check-in history."}
        </p>
      )}
    </>
  );
}
