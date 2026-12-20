import { getChallengeDayStateForDate } from "./challenge-format";

export const CHECK_IN_NOTE_MAX_LENGTH = 1000;

export type CheckInErrorCode =
  | "not_joined"
  | "before_start"
  | "after_end"
  | "already_checked_in"
  | "attachment_required"
  | "note_too_long"
  | "image_too_large"
  | "invalid_image"
  | "storage_failed"
  | "save_failed";

export type CheckInOutcome =
  | { ok: true; checkIn: CheckInRecord }
  | { ok: false; code: CheckInErrorCode };

export type CheckInRecord = {
  id: string;
  participantId: string;
  note: string | null;
  attachmentKey: string | null;
  challengeDate: string;
  createdAt: Date;
};

export type CheckInChallenge = {
  id: string;
  name: string;
  startDate: string;
  durationDays: number;
  attachmentRequired: boolean;
};

export type CheckInMembership = {
  challenge: CheckInChallenge;
  checkedIn: boolean;
};

export type CheckInTarget =
  | { kind: "none" }
  | { kind: "all_done"; challenges: CheckInChallenge[] }
  | { kind: "auto"; challenge: CheckInChallenge }
  | { kind: "choose"; challenges: CheckInChallenge[] }
  | { kind: "not_started"; challenges: CheckInChallenge[] }
  | { kind: "ended"; challenges: CheckInChallenge[] };

export function chooseCheckInTarget(
  memberships: readonly CheckInMembership[],
  challengeDate: string,
): CheckInTarget {
  const active: CheckInMembership[] = [];
  const upcoming: CheckInChallenge[] = [];
  const ended: CheckInChallenge[] = [];

  for (const membership of memberships) {
    const state = getChallengeDayStateForDate(
      membership.challenge.startDate,
      membership.challenge.durationDays,
      challengeDate,
    );
    if (state === "active") {
      active.push(membership);
    } else if (state === "before_start") {
      upcoming.push(membership.challenge);
    } else {
      ended.push(membership.challenge);
    }
  }

  if (active.length === 0) {
    if (memberships.length === 0) return { kind: "none" };
    if (upcoming.length > 0) return { kind: "not_started", challenges: upcoming };
    return { kind: "ended", challenges: ended };
  }

  // Exactly one active Challenge selects itself, even when it is already done.
  // Several active Challenges always show the picker so a repeated photo never
  // moves to another Challenge.
  if (active.length === 1) {
    const [only] = active;
    return only.checkedIn
      ? { kind: "all_done", challenges: [only.challenge] }
      : { kind: "auto", challenge: only.challenge };
  }

  const due = active.filter((membership) => !membership.checkedIn);
  if (due.length === 0) {
    return { kind: "all_done", challenges: active.map((membership) => membership.challenge) };
  }
  return { kind: "choose", challenges: due.map((membership) => membership.challenge) };
}
