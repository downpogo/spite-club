import { and, eq } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";
import { participant } from "./schema";

// Join the author to the viewer through the same challenge, including self-views.
export const viewerMembership = alias(participant, "viewer_membership");

export function sameChallengeAsViewer(userId: string) {
  return and(
    eq(viewerMembership.challengeId, participant.challengeId),
    eq(viewerMembership.userId, userId),
  );
}
