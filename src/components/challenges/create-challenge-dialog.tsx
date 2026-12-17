import { useMutation, useQueryClient } from "@tanstack/react-query";
import { format, parseISO } from "date-fns";
import { CalendarIcon, X } from "lucide-react";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { Calendar } from "@/components/ui/calendar";
import { ClubButton } from "@/components/ui/club-button";
import { leave } from "@/components/ui/motion";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useToast } from "@/components/ui/toast";
import { challengeListQuery } from "@/lib/challenge-queries";
import { createChallengeInputSchema, type CreateChallengeInput } from "@/lib/challenge-validation";
import { createChallenge } from "@/lib/challenges.functions";

const initialForm = {
  name: "",
  description: "",
  startDate: "",
  durationDays: "30",
  frequency: "daily" as const,
  attachmentRequired: false,
};

const frequencyItems: { value: "daily"; label: string }[] = [{ value: "daily", label: "Daily" }];

export function CreateChallengeDialog({
  open,
  onClose,
}: {
  open: boolean;
  onClose: (createdId?: string) => void;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const toastRef = useRef<HTMLDivElement>(null);
  const [form, setForm] = useState(initialForm);
  const [calendarOpen, setCalendarOpen] = useState(false);
  const queryClient = useQueryClient();
  const toast = useToast();
  const mutation = useMutation({
    networkMode: "always",
    mutationFn: (data: CreateChallengeInput) => createChallenge({ data }),
    onSuccess: async (created) => {
      if (dialogRef.current) await leave(dialogRef.current, () => reset(created.id));
      queryClient.setQueryData(
        challengeListQuery.queryKey,
        (current) =>
          current && [created, ...current.filter((challenge) => challenge.id !== created.id)],
      );
      void queryClient.invalidateQueries({ queryKey: challengeListQuery.queryKey });
    },
    onError: () => {
      notify("We could not create the Challenge. Please try again.");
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

  function reset(createdId?: string) {
    setForm(initialForm);
    setCalendarOpen(false);
    onClose(createdId);
  }

  function close() {
    if (!mutation.isPending && dialogRef.current) void leave(dialogRef.current, () => reset());
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (mutation.isPending) return;

    const result = createChallengeInputSchema.safeParse({
      ...form,
      durationDays: Number(form.durationDays),
    });

    if (!result.success) {
      notify(result.error.issues[0].message);
      return;
    }

    mutation.mutate(result.data);
  }

  function notify(message: string) {
    toast.error(message, toastRef.current ?? undefined);
  }

  const startDate = form.startDate ? parseISO(form.startDate) : undefined;

  return (
    <dialog
      ref={dialogRef}
      className="challenge-dialog"
      aria-labelledby="create-challenge-title"
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
    >
      <div className="challenge-dialog-scroll">
        <form className="challenge-form" onSubmit={submit}>
          <div className="challenge-form-heading">
            <h1 id="create-challenge-title">Create a Challenge</h1>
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
          <fieldset disabled={mutation.isPending}>
            <label className="club-field">
              <span>Challenge name</span>
              <input
                value={form.name}
                onChange={(event) => setForm({ ...form, name: event.target.value })}
                placeholder="e.g. 10K Steps. Zero Mercy."
                maxLength={80}
                required
              />
            </label>
            <label className="club-field club-textarea">
              <span>Challenge description (optional)</span>
              <textarea
                value={form.description}
                onChange={(event) => setForm({ ...form, description: event.target.value })}
                placeholder="Add goals, instructions, or helpful details."
                maxLength={5000}
                rows={5}
              />
            </label>
            <div className="challenge-form-row">
              <div className="club-field">
                <span id="start-date-label">Start date</span>
                <Popover open={calendarOpen} onOpenChange={setCalendarOpen}>
                  <PopoverTrigger
                    type="button"
                    className="club-date-trigger"
                    aria-labelledby="start-date-label"
                    aria-required="true"
                    disabled={mutation.isPending}
                  >
                    <span className={startDate ? undefined : "club-date-placeholder"}>
                      {startDate ? format(startDate, "MM/dd/yyyy") : "Pick a date"}
                    </span>
                    <CalendarIcon aria-hidden="true" />
                  </PopoverTrigger>
                  <PopoverContent
                    align="start"
                    className="club-calendar-popover"
                    container={dialogRef}
                  >
                    <Calendar
                      mode="single"
                      selected={startDate}
                      onSelect={(date) => {
                        setForm({ ...form, startDate: date ? format(date, "yyyy-MM-dd") : "" });
                        setCalendarOpen(false);
                      }}
                      className="club-calendar"
                      fixedWeeks
                    />
                  </PopoverContent>
                </Popover>
              </div>
              <label className="club-field">
                <span>Duration in days</span>
                <input
                  type="number"
                  value={form.durationDays}
                  onChange={(event) => setForm({ ...form, durationDays: event.target.value })}
                  min={1}
                  max={365}
                  step={1}
                  required
                />
              </label>
            </div>
            <div className="club-field">
              <span id="frequency-label">Frequency</span>
              <Select
                items={frequencyItems}
                value={form.frequency}
                onValueChange={(value) => {
                  if (value === "daily") {
                    setForm({ ...form, frequency: value });
                  }
                }}
                disabled={mutation.isPending}
              >
                <SelectTrigger className="club-select-trigger" aria-labelledby="frequency-label">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent align="start" className="club-select-content" container={dialogRef}>
                  {frequencyItems.map((item) => (
                    <SelectItem key={item.value} value={item.value} className="club-select-item">
                      {item.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <label className="club-checkbox">
              <input
                type="checkbox"
                aria-labelledby="attachment-required-label"
                aria-describedby="attachment-required-hint"
                checked={form.attachmentRequired}
                onChange={(event) => setForm({ ...form, attachmentRequired: event.target.checked })}
              />
              <span>
                <strong id="attachment-required-label">Attachment required</strong>
                <span id="attachment-required-hint">
                  Participants must add proof when they check in.
                </span>
              </span>
            </label>
            <div className="challenge-form-actions">
              <ClubButton tone="secondary" onClick={close} disabled={mutation.isPending}>
                Cancel
              </ClubButton>
              <ClubButton type="submit" disabled={mutation.isPending}>
                {mutation.isPending ? "Creating…" : "Create challenge"}
              </ClubButton>
            </div>
          </fieldset>
        </form>
      </div>
      <div ref={toastRef} className="toast-viewport" aria-label="Notifications" />
    </dialog>
  );
}
