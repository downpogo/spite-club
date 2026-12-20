import { and, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { challenge, checkIn, participant } from "../db/schema";
import { getChallengeDayStateForDate, getCurrentChallengeDate } from "./challenge-format";
import { CHECK_IN_ATTACHMENT_MAX_BYTES, detectCheckInImage } from "./check-in-image";
import {
  CHECK_IN_NOTE_MAX_LENGTH,
  type CheckInOutcome,
  type CheckInRecord,
} from "./check-in-rules";

export type RecordCheckInInput = {
  userId: string;
  challengeId: string;
  note: string | null;
  image: Uint8Array | null;
  now: Date;
  // Telegram fixes the day from the photo's send time.
  challengeDate?: string;
  checkInId?: string;
};

function isUniqueCheckInError(error: unknown) {
  return String(error).includes("UNIQUE constraint failed");
}

export async function recordCheckIn(
  db: D1Database,
  attachments: R2Bucket,
  input: RecordCheckInInput,
): Promise<CheckInOutcome> {
  const database = drizzle(db);
  const challengeDate = input.challengeDate ?? getCurrentChallengeDate(input.now);
  const [membership] = await database
    .select({ challenge, participantId: participant.id })
    .from(participant)
    .innerJoin(challenge, eq(challenge.id, participant.challengeId))
    .where(
      and(eq(participant.challengeId, input.challengeId), eq(participant.userId, input.userId)),
    )
    .limit(1);

  if (!membership) return { ok: false, code: "not_joined" };

  const dayState = getChallengeDayStateForDate(
    membership.challenge.startDate,
    membership.challenge.durationDays,
    challengeDate,
  );
  if (dayState === "before_start") return { ok: false, code: "before_start" };
  if (dayState === "after_end") return { ok: false, code: "after_end" };

  const [existing] = await database
    .select({ id: checkIn.id })
    .from(checkIn)
    .where(
      and(
        eq(checkIn.participantId, membership.participantId),
        eq(checkIn.challengeDate, challengeDate),
      ),
    )
    .limit(1);
  if (existing) return { ok: false, code: "already_checked_in" };

  const note = input.note?.trim() || null;
  if (note && note.length > CHECK_IN_NOTE_MAX_LENGTH) {
    return { ok: false, code: "note_too_long" };
  }

  if (membership.challenge.attachmentRequired && !input.image) {
    return { ok: false, code: "attachment_required" };
  }

  if (input.image && input.image.length > CHECK_IN_ATTACHMENT_MAX_BYTES) {
    return { ok: false, code: "image_too_large" };
  }

  const image = input.image ? detectCheckInImage(input.image) : null;
  if (input.image && !image) {
    return { ok: false, code: "invalid_image" };
  }

  const checkInId = input.checkInId ?? crypto.randomUUID();
  let attachmentKey: string | null = null;
  if (input.image && image) {
    attachmentKey = `challenge/${input.challengeId}/${checkInId}.${image.extension}`;
    try {
      await attachments.put(attachmentKey, input.image, {
        httpMetadata: { contentType: image.contentType },
      });
    } catch {
      return { ok: false, code: "storage_failed" };
    }
  }

  try {
    const [created] = await database
      .insert(checkIn)
      .values({
        id: checkInId,
        participantId: membership.participantId,
        note,
        attachmentKey,
        challengeDate,
        createdAt: input.now,
      })
      .returning();

    const record: CheckInRecord = {
      id: created.id,
      participantId: created.participantId,
      note: created.note,
      attachmentKey: created.attachmentKey,
      challengeDate: created.challengeDate,
      createdAt: created.createdAt,
    };
    return { ok: true, checkIn: record };
  } catch (error) {
    if (attachmentKey) {
      await attachments.delete(attachmentKey).catch(() => undefined);
    }
    if (isUniqueCheckInError(error)) return { ok: false, code: "already_checked_in" };
    return { ok: false, code: "save_failed" };
  }
}
