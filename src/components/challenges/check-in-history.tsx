import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { ArrowLeft, X } from "lucide-react";
import { useRef, useState } from "react";
import { ParticipantAvatar } from "@/components/challenges/participant-avatar";
import { RequestError } from "@/components/challenges/request-error";
import { leave } from "@/components/ui/motion";
import { formatChallengeDate } from "@/lib/challenge-format";
import { historyQuery, standingsQuery } from "@/lib/challenge-queries";
import type { ChallengeSummary } from "@/lib/challenge-validation";

export function CheckInHistory({
  challenge,
  participantId,
}: {
  challenge: ChallengeSummary;
  participantId: string;
}) {
  const scores = useQuery(standingsQuery(challenge.id));
  const person = scores.data?.find((row) => row.id === participantId);
  const history = useQuery(historyQuery(challenge.id, participantId));
  const dialog = useRef<HTMLDialogElement>(null);
  const [image, setImage] = useState<{ src: string; alt: string } | null>(null);

  return (
    <section className="club-content history-content" aria-label="Participant history">
      <div className="challenge-details-heading">
        <Link
          to="/challenges/$challengeId"
          params={{ challengeId: challenge.id }}
          search={{}}
          className="back-button"
          aria-label="Back to leaderboard"
          replace
          viewTransition
        >
          <ArrowLeft aria-hidden="true" />
        </Link>
        <p className="club-eyebrow">LEADERBOARD</p>
      </div>
      {scores.isError || history.isError ? (
        <RequestError
          message="We could not load this check-in history."
          isRetrying={history.isFetching || scores.isFetching}
          onRetry={() => {
            void scores.refetch();
            void history.refetch();
          }}
        />
      ) : scores.isPending || history.isPending ? (
        <output>Loading check-ins…</output>
      ) : !person ? (
        <p>Participant not found.</p>
      ) : (
        <>
          <div className="history-person">
            <h1>
              <ParticipantAvatar name={person.name} image={person.image} />
              <span>{person.name}</span>
            </h1>
            <p>{challenge.name}</p>
          </div>
          <div className="club-list-panel history-panel">
            <div className="club-list-heading">
              <h2>Check-in history</h2>
              <span>{history.data.length} total</span>
            </div>
            <section
              className="history-list challenge-dialog-scroll"
              aria-label="Check-ins"
              // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- Allow keyboard scrolling even when no entries have attachments.
              tabIndex={0}
            >
              {history.data.length === 0 && <p>No check-ins yet.</p>}
              {history.data.map((entry) => {
                const date = formatChallengeDate(entry.challengeDate);
                const src = entry.attachmentKey && `/attachments/${entry.attachmentKey}`;
                const alt = `${person.name}’s check-in for ${date}`;
                return (
                  <article className="history-entry" key={entry.id}>
                    <div>
                      <h3>
                        <time dateTime={entry.challengeDate}>{date}</time>
                      </h3>
                      {entry.note && <p>{entry.note}</p>}
                    </div>
                    {src && (
                      <button
                        type="button"
                        className="history-thumbnail"
                        aria-label={`View image for ${date}`}
                        onClick={() => {
                          setImage({ src, alt });
                          dialog.current?.showModal();
                        }}
                      >
                        <img src={src} alt="" loading="lazy" />
                      </button>
                    )}
                  </article>
                );
              })}
            </section>
          </div>
          <dialog
            ref={dialog}
            className="attachment-viewer"
            aria-label="Check-in image"
            closedby="any"
            onCancel={(event) => {
              event.preventDefault();
              void leave(event.currentTarget, () => setImage(null));
            }}
          >
            <button
              type="button"
              className="dialog-close"
              aria-label="Close image"
              onClick={() => {
                if (dialog.current) void leave(dialog.current, () => setImage(null));
              }}
            >
              <X aria-hidden="true" />
            </button>
            {image && <img src={image.src} alt={image.alt} />}
          </dialog>
        </>
      )}
    </section>
  );
}
