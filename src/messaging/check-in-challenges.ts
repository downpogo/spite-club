import { and, asc, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { challenge, checkIn, participant } from "../db/schema";
import type { CheckInMembership } from "../lib/check-in-rules";

export async function loadJoinedChallenges(
  db: D1Database,
  userId: string,
  challengeDate: string,
): Promise<CheckInMembership[]> {
  const rows = await drizzle(db)
    .select({
      id: challenge.id,
      name: challenge.name,
      startDate: challenge.startDate,
      durationDays: challenge.durationDays,
      attachmentRequired: challenge.attachmentRequired,
      checkInId: checkIn.id,
    })
    .from(participant)
    .innerJoin(challenge, eq(challenge.id, participant.challengeId))
    .leftJoin(
      checkIn,
      and(eq(checkIn.participantId, participant.id), eq(checkIn.challengeDate, challengeDate)),
    )
    .where(eq(participant.userId, userId))
    .orderBy(asc(participant.joinedAt), asc(participant.id));

  return rows.map((row) => ({
    challenge: {
      id: row.id,
      name: row.name,
      startDate: row.startDate,
      durationDays: row.durationDays,
      attachmentRequired: row.attachmentRequired,
    },
    checkedIn: row.checkInId !== null,
  }));
}
