import { createServerFn } from "@tanstack/react-start";
import { getRequestHeaders, setResponseHeader } from "@tanstack/react-start/server";
import { env } from "cloudflare:workers";
import { and, asc, count, desc, eq, lte, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { sameChallengeAsViewer, viewerMembership } from "@/db/challenge-membership";
import { challenge, checkIn, participant, user } from "@/db/schema";
import { getAuth } from "@/lib/auth.server";
import { getLink } from "@/messaging/links";
import {
  getChallengeDayState,
  getCurrentChallengeDate,
  getElapsedChallengeDays,
} from "@/lib/challenge-format";
import { recordCheckIn } from "@/lib/check-in.server";
import { CHECK_IN_IMAGE_SIZE_MESSAGE, CHECK_IN_IMAGE_TYPE_MESSAGE } from "@/lib/check-in-image";
import type { CheckInErrorCode } from "@/lib/check-in-rules";
import {
  challengeCardSchema,
  challengeIdSchema,
  challengeListSchema,
  challengeSummarySchema,
  checkInResponseSchema,
  createChallengeInputSchema,
  createCheckInInputSchema,
  historyInputSchema,
  joinChallengeResponseSchema,
  standingsSchema,
  viewerSchema,
  type CheckInStatus,
} from "@/lib/challenge-validation";

function getDb() {
  return drizzle(env.DB);
}

async function findViewer() {
  setResponseHeader("Cache-Control", "private, no-store");
  const session = await getAuth().api.getSession({ headers: getRequestHeaders() });

  if (!session) {
    return null;
  }

  const [record] = await getDb()
    .select({ role: user.role })
    .from(user)
    .where(eq(user.id, session.user.id))
    .limit(1);

  if (!record) {
    throw new Error("Your user account could not be found.");
  }

  return {
    id: session.user.id,
    name: session.user.name,
    image: session.user.image,
    role: record.role,
  };
}

async function requireUser() {
  const viewer = await findViewer();

  if (!viewer) {
    throw new Error("You must sign in to continue.");
  }

  return viewer;
}

async function requireAdmin() {
  const viewer = await requireUser();

  if (viewer.role !== "admin") {
    throw new Error("Only an Admin can create a Challenge.");
  }

  return viewer;
}

function getCheckInFields(
  challengeData: { startDate: string; durationDays: number },
  isJoined: boolean,
  checkedInAt: Date | null,
  now: Date,
) {
  const dayState = getChallengeDayState(challengeData.startDate, challengeData.durationDays, now);
  let checkInStatus: CheckInStatus = "not_joined";
  if (isJoined) {
    checkInStatus = dayState === "active" ? (checkedInAt ? "checked_in" : "available") : dayState;
  }

  return {
    elapsedDays: getElapsedChallengeDays(challengeData.startDate, challengeData.durationDays, now),
    challengeDate: getCurrentChallengeDate(now),
    checkInStatus,
    checkedInAt,
  };
}

export const getViewer = createServerFn({ method: "GET" }).handler(async () => {
  const viewer = await findViewer();
  if (!viewer) return null;
  const telegram = env.TELEGRAM_BOT_USERNAME
    ? await getLink(env.DB, { userId: viewer.id, provider: "telegram" })
    : undefined;
  return viewerSchema.parse({ ...viewer, telegram });
});

export const listChallenges = createServerFn({ method: "GET" }).handler(async () => {
  const viewer = await requireUser();
  const db = getDb();
  // Card previews stay in join order, independent of the leaderboard.
  const orderedParticipants = db
    .select({
      challengeId: participant.challengeId,
      id: user.id,
      name: user.name,
      image: user.image,
      position: sql<number>`row_number() over (
        partition by ${participant.challengeId}
        order by ${participant.joinedAt}, ${participant.id}
      )`.as("position"),
    })
    .from(participant)
    .innerJoin(user, eq(user.id, participant.userId))
    .as("ordered_participants");

  const now = new Date();
  const challengeDate = getCurrentChallengeDate(now);
  const [rows, previews] = await Promise.all([
    db
      .select({ challenge, participantId: participant.id, checkedInAt: checkIn.createdAt })
      .from(challenge)
      .leftJoin(
        participant,
        and(eq(participant.challengeId, challenge.id), eq(participant.userId, viewer.id)),
      )
      .leftJoin(
        checkIn,
        and(eq(checkIn.participantId, participant.id), eq(checkIn.challengeDate, challengeDate)),
      )
      .orderBy(desc(challenge.createdAt)),
    db
      .select()
      .from(orderedParticipants)
      .where(lte(orderedParticipants.position, 3))
      .orderBy(asc(orderedParticipants.position)),
  ]);
  const previewsByChallenge = new Map<string, typeof previews>();
  for (const preview of previews) {
    const existing = previewsByChallenge.get(preview.challengeId);
    if (existing) {
      existing.push(preview);
    } else {
      previewsByChallenge.set(preview.challengeId, [preview]);
    }
  }

  return challengeListSchema.parse(
    rows.map((row) => ({
      ...row.challenge,
      ...getCheckInFields(row.challenge, row.participantId !== null, row.checkedInAt, now),
      isJoined: row.participantId !== null,
      participants: previewsByChallenge.get(row.challenge.id) ?? [],
    })),
  );
});

export const getChallenge = createServerFn({ method: "GET" })
  .validator(challengeIdSchema)
  .handler(async ({ data: challengeId }) => {
    const viewer = await requireUser();
    const now = new Date();
    const [row] = await getDb()
      .select({ challenge, participantId: participant.id, checkedInAt: checkIn.createdAt })
      .from(challenge)
      .leftJoin(
        participant,
        and(eq(participant.challengeId, challenge.id), eq(participant.userId, viewer.id)),
      )
      .leftJoin(
        checkIn,
        and(
          eq(checkIn.participantId, participant.id),
          eq(checkIn.challengeDate, getCurrentChallengeDate(now)),
        ),
      )
      .where(eq(challenge.id, challengeId))
      .limit(1);

    if (!row) {
      throw new Error("Challenge not found.");
    }

    return challengeSummarySchema.parse({
      ...row.challenge,
      ...getCheckInFields(row.challenge, row.participantId !== null, row.checkedInAt, now),
      isJoined: row.participantId !== null,
    });
  });

export const getStandings = createServerFn({ method: "GET" })
  .validator(challengeIdSchema)
  .handler(async ({ data: challengeId }) => {
    await requireUser();
    const score = count(checkIn.id);
    const rows = await getDb()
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
  });

export const getCheckInHistory = createServerFn({ method: "GET" })
  .validator(historyInputSchema)
  .handler(async ({ data }) => {
    const viewer = await requireUser();
    return getDb()
      .select({
        id: checkIn.id,
        challengeDate: checkIn.challengeDate,
        note: checkIn.note,
        attachmentKey: checkIn.attachmentKey,
      })
      .from(checkIn)
      .innerJoin(participant, eq(participant.id, checkIn.participantId))
      .innerJoin(viewerMembership, sameChallengeAsViewer(viewer.id))
      .where(
        and(eq(participant.challengeId, data.challengeId), eq(participant.id, data.participantId)),
      )
      .orderBy(desc(checkIn.challengeDate));
  });

export const createChallenge = createServerFn({ method: "POST" })
  .validator(createChallengeInputSchema)
  .handler(async ({ data }) => {
    const admin = await requireAdmin();
    const [created] = await getDb()
      .insert(challenge)
      .values({
        id: crypto.randomUUID(),
        ...data,
        createdBy: admin.id,
      })
      .returning();

    return challengeCardSchema.parse({
      ...created,
      ...getCheckInFields(created, false, null, new Date()),
      isJoined: false,
      participants: [],
    });
  });

export const joinChallenge = createServerFn({ method: "POST" })
  .validator(challengeIdSchema)
  .handler(async ({ data: challengeId }) => {
    const viewer = await requireUser();
    const [existing] = await getDb()
      .select({ id: challenge.id })
      .from(challenge)
      .where(eq(challenge.id, challengeId))
      .limit(1);

    if (!existing) {
      throw new Error("Challenge not found.");
    }

    await getDb()
      .insert(participant)
      .values({
        id: crypto.randomUUID(),
        challengeId,
        userId: viewer.id,
      })
      .onConflictDoNothing({ target: [participant.challengeId, participant.userId] });

    return joinChallengeResponseSchema.parse({ challengeId, isJoined: true });
  });

const checkInErrorMessages: Record<CheckInErrorCode, string> = {
  not_joined: "Join this Challenge to check in.",
  before_start: "This Challenge has not started yet.",
  after_end: "This Challenge has ended.",
  already_checked_in: "You already checked in today.",
  attachment_required: "Add an attachment to check in.",
  note_too_long: "Note must be 1,000 characters or fewer.",
  image_too_large: CHECK_IN_IMAGE_SIZE_MESSAGE,
  invalid_image: CHECK_IN_IMAGE_TYPE_MESSAGE,
  storage_failed: "We could not upload your attachment. Please try again.",
  save_failed: "We could not save your Check-in. Please try again.",
};

function decodeAttachment(attachment: string): Uint8Array {
  try {
    const binary = atob(attachment);
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index++) {
      bytes[index] = binary.charCodeAt(index);
    }
    return bytes;
  } catch {
    throw new Error("The attachment could not be read. Please choose it again.");
  }
}

export const createCheckIn = createServerFn({ method: "POST" })
  .validator(createCheckInInputSchema)
  .handler(async ({ data }) => {
    const viewer = await requireUser();
    const outcome = await recordCheckIn(env.DB, env.ATTACHMENTS, {
      userId: viewer.id,
      challengeId: data.challengeId,
      note: data.note,
      image: data.attachment ? decodeAttachment(data.attachment) : null,
      now: new Date(),
    });

    if (!outcome.ok) {
      throw new Error(checkInErrorMessages[outcome.code]);
    }

    return checkInResponseSchema.parse({
      ...outcome.checkIn,
      challengeId: data.challengeId,
    });
  });
