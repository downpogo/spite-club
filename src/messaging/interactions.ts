import { getChallengeDateMidnight } from "../lib/challenge-format";

export const INTERACTION_LIFETIME_MS = 10 * 60 * 1000;

export type InteractionState =
  | "awaiting_photo"
  | "awaiting_photo_or_skip"
  | "awaiting_challenge"
  | "awaiting_choice";

export type MessagingInteraction = {
  id: string;
  linkId: string;
  provider: string;
  chatId: string;
  state: InteractionState;
  challengeId: string | null;
  choices: string[];
  mediaFileId: string | null;
  mediaFileUniqueId: string | null;
  note: string | null;
  challengeDate: string;
  createdAt: number;
  expiresAt: number;
};

type InteractionRow = Omit<MessagingInteraction, "choices"> & { choices: string | null };

export type NewInteraction = {
  id: string;
  linkId: string;
  provider: string;
  chatId: string;
  state: InteractionState;
  challengeId?: string | null;
  choices?: string[] | null;
  mediaFileId?: string | null;
  mediaFileUniqueId?: string | null;
  note?: string | null;
  challengeDate: string;
  createdAt: number;
  expiresAt: number;
};

const columns = `id, link_id AS linkId, provider, chat_id AS chatId, state,
  challenge_id AS challengeId, choices, media_file_id AS mediaFileId,
  media_file_unique_id AS mediaFileUniqueId, note, challenge_date AS challengeDate,
  created_at AS createdAt, expires_at AS expiresAt`;

function parseChoices(value: string | null): string[] {
  if (!value) return [];
  try {
    const parsed: unknown = JSON.parse(value);
    return Array.isArray(parsed) && parsed.every((item) => typeof item === "string") ? parsed : [];
  } catch {
    return [];
  }
}

function parseRow(row: InteractionRow | null): MessagingInteraction | null {
  if (!row) return null;
  return { ...row, choices: parseChoices(row.choices) };
}

export function getInteractionExpiry(now: Date, challengeDate: string): Date {
  return new Date(
    Math.min(
      now.getTime() + INTERACTION_LIFETIME_MS,
      getChallengeDateMidnight(challengeDate).getTime(),
    ),
  );
}

export async function getInteractionForChat(
  db: D1Database,
  linkId: string,
  chatId: string,
  now = Date.now(),
): Promise<MessagingInteraction | null> {
  const row = await db
    .prepare(`SELECT ${columns} FROM messaging_interaction
      WHERE link_id = ? AND chat_id = ? AND expires_at > ?`)
    .bind(linkId, chatId, now)
    .first<InteractionRow>();
  return parseRow(row);
}

export async function getInteraction(
  db: D1Database,
  id: string,
  now = Date.now(),
): Promise<MessagingInteraction | null> {
  const row = await db
    .prepare(`SELECT ${columns} FROM messaging_interaction WHERE id = ? AND expires_at > ?`)
    .bind(id, now)
    .first<InteractionRow>();
  return parseRow(row);
}

export async function createInteraction(
  db: D1Database,
  input: NewInteraction,
): Promise<MessagingInteraction | null> {
  const choices = input.choices ? JSON.stringify(input.choices) : null;
  const [, inserted] = await db.batch([
    db
      .prepare(
        `DELETE FROM messaging_interaction
        WHERE link_id = ? AND chat_id = ? AND expires_at <= ?`,
      )
      .bind(input.linkId, input.chatId, input.createdAt),
    db
      .prepare(
        `INSERT INTO messaging_interaction (id, link_id, provider, chat_id, state,
          challenge_id, choices, media_file_id, media_file_unique_id, note,
          challenge_date, created_at, expires_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(link_id, chat_id) DO NOTHING RETURNING id`,
      )
      .bind(
        input.id,
        input.linkId,
        input.provider,
        input.chatId,
        input.state,
        input.challengeId ?? null,
        choices,
        input.mediaFileId ?? null,
        input.mediaFileUniqueId ?? null,
        input.note ?? null,
        input.challengeDate,
        input.createdAt,
        input.expiresAt,
      ),
  ]);
  if (!inserted.results.length) return null;
  return {
    id: input.id,
    linkId: input.linkId,
    provider: input.provider,
    chatId: input.chatId,
    state: input.state,
    challengeId: input.challengeId ?? null,
    choices: input.choices ?? [],
    mediaFileId: input.mediaFileId ?? null,
    mediaFileUniqueId: input.mediaFileUniqueId ?? null,
    note: input.note ?? null,
    challengeDate: input.challengeDate,
    createdAt: input.createdAt,
    expiresAt: input.expiresAt,
  };
}

export async function transitionToPhoto(
  db: D1Database,
  id: string,
  state: "awaiting_photo" | "awaiting_photo_or_skip",
  challengeId: string,
  now: number,
): Promise<boolean> {
  const result = await db
    .prepare(
      `UPDATE messaging_interaction
      SET state = ?, challenge_id = ?, choices = NULL
      WHERE id = ? AND state = 'awaiting_challenge' AND expires_at > ?`,
    )
    .bind(state, challengeId, id, now)
    .run();
  return result.meta.changes > 0;
}

export async function deleteInteraction(db: D1Database, id: string): Promise<boolean> {
  const result = await db.prepare("DELETE FROM messaging_interaction WHERE id = ?").bind(id).run();
  return result.meta.changes > 0;
}

// Returns true only for the first event with this ID. Used to reply once per album.
export async function claimEvent(
  db: D1Database,
  provider: string,
  eventId: string,
  now = Date.now(),
): Promise<boolean> {
  const [, result] = await db.batch([
    db
      .prepare("DELETE FROM messaging_event WHERE created_at <= ?")
      .bind(now - 7 * 24 * 60 * 60 * 1000),
    db
      .prepare(
        `INSERT INTO messaging_event (id, provider, event_id, status, created_at)
        VALUES (?, ?, ?, 'done', ?)
        ON CONFLICT(provider, event_id) DO NOTHING`,
      )
      .bind(`${provider}:${eventId}`, provider, eventId, now),
  ]);
  return result.meta.changes > 0;
}

// An album burst needs one reply. A failed reply can be retried; a pending or
// completed event keeps duplicate updates silent.
export async function beginEvent(
  db: D1Database,
  provider: string,
  eventId: string,
  now = Date.now(),
): Promise<boolean> {
  const [, result] = await db.batch([
    db
      .prepare("DELETE FROM messaging_event WHERE created_at <= ?")
      .bind(now - 7 * 24 * 60 * 60 * 1000),
    db
      .prepare(
        `INSERT INTO messaging_event (id, provider, event_id, status, created_at)
        VALUES (?, ?, ?, 'processing', ?)
        ON CONFLICT(provider, event_id) DO UPDATE SET
          status = 'processing', created_at = excluded.created_at
        WHERE messaging_event.status = 'failed'`,
      )
      .bind(`${provider}:${eventId}`, provider, eventId, now),
  ]);
  return result.meta.changes > 0;
}

export async function finishEvent(
  db: D1Database,
  provider: string,
  eventId: string,
  succeeded: boolean,
): Promise<void> {
  await db
    .prepare(
      `UPDATE messaging_event SET status = ?
      WHERE provider = ? AND event_id = ? AND status = 'processing'`,
    )
    .bind(succeeded ? "done" : "failed", provider, eventId)
    .run();
}

export async function hasEvent(
  db: D1Database,
  provider: string,
  eventId: string,
): Promise<boolean> {
  const row = await db
    .prepare("SELECT 1 AS found FROM messaging_event WHERE provider = ? AND event_id = ? LIMIT 1")
    .bind(provider, eventId)
    .first<{ found: number }>();
  return row !== null;
}

// Remember which interaction a callback already consumed. Lets repeated taps
// report "already used" without overwriting the final message.
export function wasInteractionUsed(db: D1Database, provider: string, id: string) {
  return hasEvent(db, provider, `interaction-used:${id}`);
}

export async function consumeInteraction(
  db: D1Database,
  provider: string,
  id: string,
  now = Date.now(),
): Promise<boolean> {
  await claimEvent(db, provider, `interaction-used:${id}`, now);
  return deleteInteraction(db, id);
}
