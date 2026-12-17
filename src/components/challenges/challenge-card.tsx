import { Link } from "@tanstack/react-router";
import { useId } from "react";
import { CheckInIconButton } from "@/components/challenges/check-in-icon-button";
import { ParticipantAvatar } from "@/components/challenges/participant-avatar";
import type { ChallengeCardData } from "@/lib/challenge-validation";

export function ChallengeCard({
  challenge,
  isNew,
  onCheckIn,
}: {
  challenge: ChallengeCardData;
  isNew: boolean;
  onCheckIn: () => void;
}) {
  const footerId = useId();

  return (
    <article className={isNew ? "challenge-card motion-reveal" : "challenge-card"}>
      <Link
        to="/challenges/$challengeId"
        params={{ challengeId: challenge.id }}
        className="challenge-card-link"
        aria-label={`View ${challenge.name}`}
        aria-describedby={footerId}
      >
        <div className="challenge-card-top">
          <span className="club-label-text">Daily</span>
        </div>
        <h2>{challenge.name}</h2>
        {challenge.description && (
          <p className="challenge-card-description">{challenge.description}</p>
        )}
        <div className="challenge-card-meta" id={footerId}>
          <span>
            {challenge.elapsedDays} of {challenge.durationDays}{" "}
            {challenge.durationDays === 1 ? "day" : "days"}
          </span>
          {challenge.participants.length > 0 && (
            <span className="participant-stack">
              {challenge.participants.map((participant) => (
                <ParticipantAvatar
                  key={participant.id}
                  name={participant.name}
                  image={participant.image}
                />
              ))}
              <span className="sr-only">
                Participants: {challenge.participants.map(({ name }) => name).join(", ")}
              </span>
            </span>
          )}
        </div>
      </Link>
      {(challenge.checkInStatus === "available" || challenge.checkInStatus === "checked_in") && (
        <div className="challenge-card-action">
          <CheckInIconButton
            status={challenge.checkInStatus}
            challengeName={challenge.name}
            onCheckIn={onCheckIn}
          />
        </div>
      )}
    </article>
  );
}

export function LoadingChallengeCards() {
  return (
    <div className="challenge-grid">
      <output className="sr-only">Loading Challenges…</output>
      {[0, 1].map((item) => (
        <div className="challenge-card challenge-card-skeleton" key={item} aria-hidden="true">
          <span />
          <span />
          <span />
        </div>
      ))}
    </div>
  );
}
