import { Link } from "@tanstack/react-router";
import { ArrowLeft } from "lucide-react";
import { ClubButton } from "@/components/ui/club-button";
import { formatChallengeDate, formatChallengeEndDate } from "@/lib/challenge-format";
import type { ChallengeSummary } from "@/lib/challenge-validation";

export function ChallengeDetails({
  challenge,
  isJoining,
  onJoin,
}: {
  challenge: ChallengeSummary;
  isJoining: boolean;
  onJoin: () => void;
}) {
  return (
    <section className="club-content challenge-details-content" aria-label="Challenge details">
      <div className="challenge-details-heading">
        <Link to="/challenges" className="back-button" aria-label="Back to challenges">
          <ArrowLeft aria-hidden="true" />
        </Link>
        <p className="club-eyebrow">CHALLENGE DETAILS</p>
      </div>
      <article className="challenge-details">
        <div className="challenge-details-top">
          <span className="club-label-text">Daily</span>
          <span className="challenge-details-duration">
            {challenge.durationDays} {challenge.durationDays === 1 ? "DAY" : "DAYS"}
          </span>
        </div>
        <h1>{challenge.name}</h1>
        {challenge.description && <p className="challenge-description">{challenge.description}</p>}
        <dl className="challenge-schedule">
          <div>
            <dt>Start date</dt>
            <dd>{formatChallengeDate(challenge.startDate)}</dd>
          </div>
          <div>
            <dt>End date</dt>
            <dd>{formatChallengeEndDate(challenge.startDate, challenge.durationDays)}</dd>
          </div>
          <div>
            <dt>Frequency</dt>
            <dd>Daily</dd>
          </div>
        </dl>
        <div className="challenge-attachment">
          <strong>
            {challenge.attachmentRequired ? "Attachment required" : "Attachment optional"}
          </strong>
          <p>
            {challenge.attachmentRequired
              ? "Add a screenshot or photo with each Check-in."
              : "Attachments are not required for this Challenge."}
          </p>
        </div>
        {challenge.isJoined ? (
          <div className="joined-message">
            <strong>You’re in</strong>
            <p>
              <strong>You joined this Challenge.</strong>
            </p>
          </div>
        ) : (
          <div className="join-action">
            <p>
              <strong>Ready to show up?</strong>
              <span>Join this Challenge to become a Participant.</span>
            </p>
            <ClubButton onClick={onJoin} disabled={isJoining}>
              {isJoining ? "Joining…" : "Join challenge"}
            </ClubButton>
          </div>
        )}
      </article>
    </section>
  );
}
