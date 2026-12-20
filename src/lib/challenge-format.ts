const dateFormat = new Intl.DateTimeFormat("en-US", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});

const istOffsetMilliseconds = 5.5 * 60 * 60 * 1000;
const millisecondsPerDay = 24 * 60 * 60 * 1000;

function asUtcDate(startDate: string): Date {
  return new Date(`${startDate}T00:00:00.000Z`);
}

export function formatChallengeDate(startDate: string): string {
  return dateFormat.format(asUtcDate(startDate));
}

export function getChallengeEndDate(startDate: string, durationDays: number): string {
  const end = asUtcDate(startDate);
  end.setUTCDate(end.getUTCDate() + durationDays - 1);
  return end.toISOString().slice(0, 10);
}

export function formatChallengeEndDate(startDate: string, durationDays: number): string {
  return dateFormat.format(asUtcDate(getChallengeEndDate(startDate, durationDays)));
}

export function getCurrentChallengeDate(now: Date): string {
  return new Date(now.getTime() + istOffsetMilliseconds).toISOString().slice(0, 10);
}

export function getChallengeDateMidnight(challengeDate: string): Date {
  return new Date(Date.parse(`${challengeDate}T00:00:00+05:30`) + millisecondsPerDay);
}

export function getNextIstMidnight(now: Date): Date {
  return getChallengeDateMidnight(getCurrentChallengeDate(now));
}

const dayFormat = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  timeZone: "UTC",
});

export function formatChallengeDay(challengeDate: string): string {
  return dayFormat.format(asUtcDate(challengeDate));
}

export function getChallengeDayStateForDate(
  startDate: string,
  durationDays: number,
  challengeDate: string,
): "before_start" | "active" | "after_end" {
  if (challengeDate < startDate) return "before_start";
  if (challengeDate > getChallengeEndDate(startDate, durationDays)) return "after_end";
  return "active";
}

export function getChallengeDayState(
  startDate: string,
  durationDays: number,
  now: Date,
): "before_start" | "active" | "after_end" {
  return getChallengeDayStateForDate(startDate, durationDays, getCurrentChallengeDate(now));
}

export function getElapsedChallengeDays(
  startDate: string,
  durationDays: number,
  now: Date,
): number {
  const startMidnightIst = Date.parse(`${startDate}T00:00:00+05:30`);
  const elapsed = Math.floor((now.getTime() - startMidnightIst) / millisecondsPerDay);
  return Math.max(0, Math.min(elapsed, durationDays));
}
