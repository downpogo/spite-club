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

export type ChallengeTarget =
  | { kind: "none" }
  | { kind: "all_done"; challenges: CheckInChallenge[] }
  | { kind: "auto"; challenge: CheckInChallenge }
  | { kind: "choose"; challenges: CheckInChallenge[] }
  | { kind: "not_started"; challenges: CheckInChallenge[] }
  | { kind: "ended"; challenges: CheckInChallenge[] };

export function chooseChallengeTarget(
  memberships: readonly CheckInMembership[],
  challengeDate: string,
  command: "checkin" | "leaderboard",
): ChallengeTarget {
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

  const eligible = command === "leaderboard" ? active : active.filter((item) => !item.checkedIn);
  if (eligible.length === 0) {
    return { kind: "all_done", challenges: active.map((membership) => membership.challenge) };
  }
  // Count all active Challenges so a repeated photo never moves to another Challenge.
  if (active.length === 1) return { kind: "auto", challenge: active[0].challenge };
  return { kind: "choose", challenges: eligible.map((item) => item.challenge) };
}

export function chooseCheckInTarget(
  memberships: readonly CheckInMembership[],
  challengeDate: string,
) {
  return chooseChallengeTarget(memberships, challengeDate, "checkin");
}
