import { Tabs } from "@base-ui/react/tabs";
import { Link } from "@tanstack/react-router";
import { ArrowLeft } from "lucide-react";
import { useState } from "react";
import { Leaderboard } from "@/components/challenges/leaderboard";
import { ClubButton } from "@/components/ui/club-button";
import { formatChallengeDate, formatChallengeEndDate } from "@/lib/challenge-format";
import type { ChallengeSummary } from "@/lib/challenge-validation";

function CheckInAction({
  challenge,
  onCheckIn,
}: {
  challenge: ChallengeSummary;
  onCheckIn: () => void;
}) {
  const [initialStatus] = useState(challenge.checkInStatus);
  switch (challenge.checkInStatus) {
    case "available":
      return <ClubButton onClick={onCheckIn}>Check in</ClubButton>;
    case "checked_in":
      return (
        <span
          className={initialStatus === "available" ? "checkin-done motion-reveal" : "checkin-done"}
        >
          Checked in today
        </span>
      );
    case "before_start":
      return (
        <span className="checkin-state">
          Check-in opens on {formatChallengeDate(challenge.startDate)}.
        </span>
      );
    case "after_end":
      return <span className="checkin-state">This Challenge has ended.</span>;
    case "not_joined":
      return null;
  }
}

export function ChallengeDetails({
  challenge,
  isJoining,
  onJoin,
  onCheckIn,
}: {
  challenge: ChallengeSummary;
  isJoining: boolean;
  onJoin: () => void;
  onCheckIn: () => void;
}) {
  const [initiallyJoined] = useState(challenge.isJoined);
  const tabs = initiallyJoined ? ["Leaderboard", "Info"] : ["Info", "Leaderboard"];
  const action = <CheckInAction challenge={challenge} onCheckIn={onCheckIn} />;

  return (
    <section className="club-content challenge-details-content" aria-label="Challenge details">
      <div className="challenge-details-heading">
        <Link to="/challenges" className="back-button" aria-label="Back to challenges">
          <ArrowLeft aria-hidden="true" />
        </Link>
        <p className="club-eyebrow">CHALLENGE DETAILS</p>
      </div>
      <Tabs.Root defaultValue={tabs[0]}>
        <Tabs.List className="challenge-tabs" aria-label="Challenge">
          {tabs.map((tab) => (
            <Tabs.Tab key={tab} value={tab}>
              {tab}
            </Tabs.Tab>
          ))}
        </Tabs.List>
        <Tabs.Panel value="Leaderboard">
          <div className="standings-heading">
            <h1>{challenge.name}</h1>
            {action}
          </div>
          <Leaderboard challenge={challenge} />
        </Tabs.Panel>
        <Tabs.Panel value="Info">
          <article className="challenge-details">
            <div className="challenge-details-top">
              <span className="club-label-text">Daily</span>
              <span className="challenge-details-duration">
                {challenge.durationDays} {challenge.durationDays === 1 ? "DAY" : "DAYS"}
              </span>
            </div>
            <h1>{challenge.name}</h1>
            {challenge.description && (
              <p className="challenge-description">{challenge.description}</p>
            )}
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
              <div className={initiallyJoined ? "joined-message" : "joined-message motion-reveal"}>
                <strong>You’re in</strong>
                <p>
                  <strong>You joined this Challenge.</strong>
                </p>
                <div className="joined-action">{action}</div>
              </div>
            ) : (
              <div className="join-action">
                <p>
                  <strong>Ready to show up?</strong>
                  <span>Join this Challenge to become a Participant.</span>
                </p>
                <ClubButton onClick={onJoin} disabled={isJoining}>
                  <span key={String(isJoining)} className="motion-fade">
                    {isJoining ? "Joining…" : "Join challenge"}
                  </span>
                </ClubButton>
              </div>
            )}
          </article>
        </Tabs.Panel>
      </Tabs.Root>
    </section>
  );
}
