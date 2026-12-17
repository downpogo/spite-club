import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ImagePlus, X } from "lucide-react";
import { type ChangeEvent, type FormEvent, useEffect, useRef, useState } from "react";
import { ClubButton } from "@/components/ui/club-button";
import { leave } from "@/components/ui/motion";
import { useToast } from "@/components/ui/toast";
import {
  checkInImageAccept,
  encodeCheckInAttachment,
  readCheckInAttachment,
  type ReadCheckInAttachment,
} from "@/lib/check-in-image-browser";
import { recordCheckIn } from "@/lib/challenge-queries";
import type { ChallengeSummary } from "@/lib/challenge-validation";
import { createCheckIn } from "@/lib/challenges.functions";

type AttachmentSelection = ReadCheckInAttachment & { previewUrl: string };

type CheckInDialogProps = {
  challenge: ChallengeSummary;
  open: boolean;
  onClose: () => void;
  onCheckedIn: () => void;
};

export function CheckInDialog({ challenge, open, onClose, onCheckedIn }: CheckInDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const toastRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const readRequest = useRef(0);
  const [note, setNote] = useState("");
  const [selection, setSelection] = useState<AttachmentSelection | null>(null);
  const [attachmentError, setAttachmentError] = useState("");
  const [isReading, setIsReading] = useState(false);
  const [isRemoving, setIsRemoving] = useState(false);
  const queryClient = useQueryClient();
  const toast = useToast();
  const mutation = useMutation({
    networkMode: "always",
    mutationFn: (selected: AttachmentSelection | null) => {
      const attachment = selected ? encodeCheckInAttachment(selected) : null;
      return createCheckIn({ data: { challengeId: challenge.id, note, attachment } });
    },
    onSuccess: async (created) => {
      if (dialogRef.current) await leave(dialogRef.current, dismiss);
      recordCheckIn(queryClient, created);
      if (
        created.isFirstCheckIn &&
        document.body.hasAttribute("data-pointer") &&
        !window.matchMedia("(prefers-reduced-motion: reduce)").matches
      )
        onCheckedIn();
    },
    onError: (error) => {
      const message =
        error instanceof Error
          ? error.message
          : "We could not save your Check-in. Please try again.";
      if (message === "Add an attachment to check in.") {
        setAttachmentError(message);
      } else {
        notify(message);
      }
    },
  });

  useEffect(() => {
    const dialog = dialogRef.current;
    if (open && !dialog?.open) {
      dialog?.showModal();
    } else if (!open && dialog?.open) {
      dialog.close();
    }
  }, [open]);

  useEffect(() => {
    return () => {
      readRequest.current += 1;
    };
  }, []);

  useEffect(() => {
    if (!selection) return;
    return () => URL.revokeObjectURL(selection.previewUrl);
  }, [selection]);

  function dismiss() {
    readRequest.current += 1;
    setNote("");
    setSelection(null);
    setAttachmentError("");
    setIsReading(false);
    onClose();
  }

  function close() {
    if (!mutation.isPending && dialogRef.current) void leave(dialogRef.current, dismiss);
  }

  function notify(message: string) {
    toast.error(message, toastRef.current ?? undefined);
  }

  async function selectFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file) return;

    const request = ++readRequest.current;
    setAttachmentError("");
    setIsReading(true);
    try {
      const attachment = await readCheckInAttachment(file);
      if (request !== readRequest.current) return;
      setSelection({ ...attachment, previewUrl: URL.createObjectURL(file) });
      setAttachmentError("");
    } catch (error) {
      if (request === readRequest.current) {
        notify(error instanceof Error ? error.message : "We could not read that image.");
      }
    } finally {
      if (request === readRequest.current) {
        setIsReading(false);
      }
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (mutation.isPending || isReading || isRemoving) return;
    if (challenge.attachmentRequired && !selection) {
      setAttachmentError("Add an attachment to check in.");
      return;
    }
    setAttachmentError("");
    mutation.mutate(selection);
  }

  const isBusy = mutation.isPending || isReading || isRemoving;

  return (
    <dialog
      ref={dialogRef}
      className="challenge-dialog"
      aria-labelledby="check-in-title"
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
    >
      <div className="challenge-dialog-scroll">
        <form className="challenge-form checkin-form" onSubmit={submit}>
          <div className="checkin-heading">
            <div className="checkin-title-group">
              <h1 id="check-in-title">Check in</h1>
              <p className="checkin-context">
                {challenge.name} · Day {challenge.elapsedDays + 1} of {challenge.durationDays}
              </p>
            </div>
            <button
              type="button"
              className="dialog-close"
              aria-label="Close dialog"
              onClick={close}
              disabled={mutation.isPending}
            >
              <X aria-hidden="true" />
            </button>
          </div>
          <label className="club-field club-textarea">
            <span>Note (optional)</span>
            <textarea
              value={note}
              onChange={(event) => setNote(event.target.value)}
              placeholder="Add a note about today's Check-in."
              maxLength={1000}
              rows={4}
              disabled={mutation.isPending}
            />
          </label>
          <section
            className="attachment-picker"
            data-state={selection ? "preview" : "empty"}
            aria-labelledby="attachment-label"
          >
            <div className="attach-head">
              <span className="attach-label" id="attachment-label">
                Attachment
              </span>
            </div>
            <input
              ref={inputRef}
              className="attachment-input"
              type="file"
              accept={checkInImageAccept}
              onChange={(event) => void selectFile(event)}
              disabled={isBusy}
              tabIndex={-1}
              aria-hidden="true"
            />
            {selection ? (
              <div className="attach-preview">
                <div className="attach-frame">
                  <img src={selection.previewUrl} alt="Selected attachment preview" />
                  <button
                    type="button"
                    className="attach-remove"
                    aria-label="Remove attachment"
                    title="Remove attachment"
                    onClick={(event) => {
                      const preview = event.currentTarget.closest<HTMLElement>(".attach-preview");
                      if (!preview) return;
                      setIsRemoving(true);
                      void leave(preview, () => {
                        setSelection(null);
                        setAttachmentError("");
                        setIsRemoving(false);
                      });
                    }}
                    disabled={mutation.isPending}
                  >
                    <X aria-hidden="true" />
                  </button>
                </div>
              </div>
            ) : (
              <button
                type="button"
                className="attach-empty"
                onClick={() => inputRef.current?.click()}
                disabled={isBusy}
                aria-describedby={attachmentError ? "attachment-error" : undefined}
              >
                <ImagePlus aria-hidden="true" />
                <span className="attach-empty-title">Add an attachment</span>
                <span className="attach-empty-hint">Tap to attach a file to this Check-in.</span>
              </button>
            )}
          </section>
          <div className="challenge-form-actions checkin-actions">
            <ClubButton tone="secondary" onClick={close} disabled={mutation.isPending}>
              Cancel
            </ClubButton>
            <ClubButton type="submit" disabled={isBusy}>
              {isReading ? "Preparing…" : mutation.isPending ? "Checking in…" : "Check in"}
            </ClubButton>
          </div>
          <p className="checkin-error" id="attachment-error" role="alert">
            {attachmentError}
          </p>
        </form>
      </div>
      <div ref={toastRef} className="toast-viewport" aria-label="Notifications" />
    </dialog>
  );
}
