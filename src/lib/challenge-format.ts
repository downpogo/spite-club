const dateFormat = new Intl.DateTimeFormat("en-US", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});

function asUtcDate(startDate: string): Date {
  return new Date(`${startDate}T00:00:00.000Z`);
}

export function formatChallengeDate(startDate: string): string {
  return dateFormat.format(asUtcDate(startDate));
}

export function formatChallengeEndDate(startDate: string, durationDays: number): string {
  const end = asUtcDate(startDate);
  end.setUTCDate(end.getUTCDate() + durationDays - 1);

  return dateFormat.format(end);
}

export function getElapsedChallengeDays(
  startDate: string,
  durationDays: number,
  now: Date,
): number {
  const startMidnightIst = Date.parse(`${startDate}T00:00:00+05:30`);
  const millisecondsPerDay = 24 * 60 * 60 * 1000;
  const elapsed = Math.floor((now.getTime() - startMidnightIst) / millisecondsPerDay);
  return Math.max(0, Math.min(elapsed, durationDays));
}
