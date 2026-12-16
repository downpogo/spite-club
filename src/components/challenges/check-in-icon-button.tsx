import { Check, Plus } from "lucide-react";
import type { CheckInStatus } from "@/lib/challenge-validation";

export function CheckInIconButton({
  status,
  challengeName,
  onCheckIn,
}: {
  status: CheckInStatus;
  challengeName: string;
  onCheckIn: () => void;
}) {
  if (status === "checked_in") {
    return (
      <span className="checkin-icon" data-state="done" title="Checked in today">
        <Check aria-hidden="true" />
        <span className="sr-only">Checked in today</span>
      </span>
    );
  }

  if (status !== "available") return null;

  return (
    <button
      type="button"
      className="checkin-icon"
      data-state="available"
      aria-label={`Check in to ${challengeName}`}
      title="Check in"
      onClick={onCheckIn}
    >
      <Plus aria-hidden="true" />
    </button>
  );
}
