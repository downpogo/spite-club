import { asc, count, desc, eq, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { checkIn, participant, user } from "../db/schema";
import { standingsSchema } from "./challenge-validation";

export async function loadStandings(db: D1Database, challengeId: string) {
  const score = count(checkIn.id);
  const rows = await drizzle(db)
    .select({
      id: participant.id,
      name: user.name,
      image: user.image,
      score,
      rank: sql<number>`rank() over (order by ${score} desc)`,
    })
    .from(participant)
    .innerJoin(user, eq(user.id, participant.userId))
    .leftJoin(checkIn, eq(checkIn.participantId, participant.id))
    .where(eq(participant.challengeId, challengeId))
    .groupBy(participant.id)
    .orderBy(desc(score), asc(participant.joinedAt), asc(participant.id));

  return standingsSchema.parse(rows);
}
