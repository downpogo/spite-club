const lifetime = 5 * 60 * 1000;
const maxAttempts = 5;
const encoder = new TextEncoder();

type Identity = { provider: string; userId: string };
export type MessagingLink = { id: string; displayName: string | null };
export type SenderLink = { id: string; userId: string; displayName: string | null };

async function tokenHash(token: string) {
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(token));
  return btoa(String.fromCharCode(...new Uint8Array(digest)));
}

async function sign(secret: string, parts: string[]) {
  if (secret.length < 32) throw new Error("Messaging links are not configured.");
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return crypto.subtle.sign("HMAC", key, encoder.encode(JSON.stringify(parts)));
}

async function codeHash(secret: string, id: string, code: string) {
  const digest = await sign(secret, ["verify", id, code]);
  return btoa(String.fromCharCode(...new Uint8Array(digest)));
}

export function getLink(db: D1Database, { userId, provider }: Identity) {
  return db
    .prepare(`SELECT id, external_display_name AS displayName FROM messaging_link
    WHERE user_id = ? AND provider = ?`)
    .bind(userId, provider)
    .first<MessagingLink>();
}

export function getLinkBySender(db: D1Database, provider: string, externalUserId: string) {
  return db
    .prepare(`SELECT id, user_id AS userId, external_display_name AS displayName
    FROM messaging_link WHERE provider = ? AND external_user_id = ?`)
    .bind(provider, externalUserId)
    .first<SenderLink>();
}

export async function beginLink(db: D1Database, { userId, provider }: Identity) {
  const id = crypto.randomUUID();
  const token = crypto.randomUUID();
  const hash = await tokenHash(token);
  const now = Date.now();
  const expiresAt = now + lifetime;
  const [, result] = await db.batch([
    db.prepare("DELETE FROM messaging_link_request WHERE expires_at <= ?").bind(now),
    db
      .prepare(`INSERT INTO messaging_link_request (id, user_id, provider, token_hash, created_at, expires_at)
      SELECT ?, ?, ?, ?, ?, ? WHERE NOT EXISTS
        (SELECT 1 FROM messaging_link WHERE user_id = ? AND provider = ?)
      ON CONFLICT(user_id, provider) DO UPDATE SET
        id = excluded.id, token_hash = excluded.token_hash, created_at = excluded.created_at,
        expires_at = excluded.expires_at, external_user_id = NULL, external_display_name = NULL,
        code_hash = NULL, failed_attempts = 0
      WHERE messaging_link_request.created_at <= ?`)
      .bind(id, userId, provider, hash, now, expiresAt, userId, provider, now - 10_000),
  ]);
  return result.meta.changes ? { id, token, expiresAt } : null;
}

export async function claimLink(
  db: D1Database,
  secret: string,
  sender: { provider: string; externalUserId: string; displayName: string | null },
  token: string,
) {
  const hash = await tokenHash(token);
  const { provider, externalUserId, displayName } = sender;
  const request = await db
    .prepare(`SELECT id FROM messaging_link_request
    WHERE token_hash = ? AND provider = ? AND expires_at > ?`)
    .bind(hash, provider, Date.now())
    .first<{ id: string }>();
  if (!request) return null;

  // A redelivered webhook must send the same code without storing it in plaintext.
  const bytes = await sign(secret, ["issue", request.id, provider, externalUserId]);
  const code = String(new DataView(bytes).getUint32(0) % 1_000_000).padStart(6, "0");
  const digest = await codeHash(secret, request.id, code);
  const result = await db
    .prepare(`UPDATE messaging_link_request
    SET external_user_id = ?, external_display_name = ?, code_hash = ?
    WHERE id = ? AND expires_at > ? AND failed_attempts < ?
      AND (external_user_id IS NULL OR external_user_id = ?)
      AND NOT EXISTS (SELECT 1 FROM messaging_link WHERE provider = ? AND external_user_id = ?)`)
    .bind(
      externalUserId,
      displayName,
      digest,
      request.id,
      Date.now(),
      maxAttempts,
      externalUserId,
      provider,
      externalUserId,
    )
    .run();
  return result.meta.changes ? code : null;
}

export async function confirmLink(
  db: D1Database,
  secret: string,
  { provider, userId }: Identity,
  requestId: string,
  code: string,
) {
  const digest = await codeHash(secret, requestId, code);
  const now = Date.now();
  const owner = [requestId, provider, userId];
  const active = `id = ? AND provider = ? AND user_id = ? AND expires_at > ? AND failed_attempts < ?`;
  const params = [...owner, now, maxAttempts];
  // All decisions, including the attempt limit, use the same D1 transaction.
  const [wrong, inserted, consumed, waiting] = await db.batch<Record<string, unknown>>([
    db
      .prepare(`UPDATE messaging_link_request SET failed_attempts = failed_attempts + 1
      WHERE ${active} AND code_hash <> ? RETURNING failed_attempts`)
      .bind(...params, digest),
    db
      .prepare(`INSERT INTO messaging_link (id, provider, user_id, external_user_id, external_display_name, linked_at)
      SELECT ?, provider, user_id, external_user_id, external_display_name, ?
      FROM messaging_link_request WHERE ${active} AND code_hash = ?
      ON CONFLICT DO NOTHING RETURNING id, external_display_name AS displayName`)
      .bind(crypto.randomUUID(), now, ...params, digest),
    db
      .prepare(`DELETE FROM messaging_link_request WHERE ${active} AND code_hash = ?`)
      .bind(...params, digest),
    db
      .prepare(`SELECT id FROM messaging_link_request WHERE ${active} AND code_hash IS NULL`)
      .bind(...params),
  ]);
  if (inserted.results.length)
    return { status: "linked", link: inserted.results[0] as MessagingLink } as const;
  if (consumed.meta.changes) return { status: "conflict" } as const;
  if (waiting.results.length) return { status: "waiting" } as const;
  if (wrong.results.length && Number(wrong.results[0].failed_attempts) < maxAttempts) {
    return { status: "incorrect" } as const;
  }
  return { status: "expired" } as const;
}

export async function disconnectLink(db: D1Database, { userId, provider }: Identity, id: string) {
  const [, , result] = await db.batch([
    db
      .prepare(`DELETE FROM messaging_interaction WHERE link_id = ? AND
      EXISTS (SELECT 1 FROM messaging_link WHERE id = ? AND user_id = ? AND provider = ?)`)
      .bind(id, id, userId, provider),
    db
      .prepare(`DELETE FROM messaging_link_request WHERE provider = ? AND
      EXISTS (SELECT 1 FROM messaging_link AS link WHERE link.user_id = ? AND link.provider = ? AND link.id = ?
        AND (messaging_link_request.user_id = link.user_id OR messaging_link_request.external_user_id = link.external_user_id))`)
      .bind(provider, userId, provider, id),
    db
      .prepare("DELETE FROM messaging_link WHERE user_id = ? AND provider = ? AND id = ?")
      .bind(userId, provider, id),
  ]);
  return result.meta.changes > 0;
}
