import { sql } from "drizzle-orm";
import { check, index, integer, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

const timestamps = {
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$onUpdate(() => new Date()),
};

export const user = sqliteTable("user", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: integer("email_verified", { mode: "boolean" }).notNull().default(false),
  role: text("role", { enum: ["user", "admin"] })
    .notNull()
    .default("user"),
  image: text("image"),
  ...timestamps,
});

// Messaging identities can act through the bot but cannot sign in to the website.
export const messagingLink = sqliteTable(
  "messaging_link",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    provider: text("provider").notNull(),
    externalUserId: text("external_user_id").notNull(),
    externalDisplayName: text("external_display_name"),
    linkedAt: integer("linked_at", { mode: "timestamp_ms" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (table) => [
    uniqueIndex("messaging_link_user_provider_idx").on(table.userId, table.provider),
    uniqueIndex("messaging_link_provider_sender_idx").on(table.provider, table.externalUserId),
  ],
);

export const messagingLinkRequest = sqliteTable(
  "messaging_link_request",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    provider: text("provider").notNull(),
    tokenHash: text("token_hash").notNull().unique(),
    // The verified private chat supplies these fields after the User opens the bot.
    externalUserId: text("external_user_id"),
    externalDisplayName: text("external_display_name"),
    codeHash: text("code_hash"),
    failedAttempts: integer("failed_attempts").notNull().default(0),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .notNull()
      .$defaultFn(() => new Date()),
    expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
  },
  (table) => [
    uniqueIndex("messaging_link_request_user_provider_idx").on(table.userId, table.provider),
    index("messaging_link_request_expiry_idx").on(table.expiresAt),
    check(
      "messaging_link_request_sender_code",
      sql`(${table.externalUserId} is null) = (${table.codeHash} is null)`,
    ),
    check("messaging_link_request_attempts", sql`${table.failedAttempts} >= 0`),
    check("messaging_link_request_expiry", sql`${table.expiresAt} > ${table.createdAt}`),
  ],
);

export const challenge = sqliteTable(
  "challenge",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    description: text("description"),
    startDate: text("start_date").notNull(),
    durationDays: integer("duration_days").notNull(),
    frequency: text("frequency", { enum: ["daily"] })
      .notNull()
      .default("daily"),
    attachmentRequired: integer("attachment_required", { mode: "boolean" })
      .notNull()
      .default(false),
    createdBy: text("created_by")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    ...timestamps,
  },
  (table) => [
    index("challenge_created_by_idx").on(table.createdBy),
    index("challenge_start_date_idx").on(table.startDate),
  ],
);

// One unfinished bot interaction per linked chat. Delete when the link or Challenge goes.
export const messagingInteraction = sqliteTable(
  "messaging_interaction",
  {
    id: text("id").primaryKey(),
    linkId: text("link_id")
      .notNull()
      .references(() => messagingLink.id, { onDelete: "cascade" }),
    provider: text("provider").notNull(),
    chatId: text("chat_id").notNull(),
    state: text("state", {
      enum: ["awaiting_photo", "awaiting_photo_or_skip", "awaiting_challenge", "awaiting_choice"],
    }).notNull(),
    challengeId: text("challenge_id").references(() => challenge.id, { onDelete: "cascade" }),
    choices: text("choices"),
    mediaFileId: text("media_file_id"),
    mediaFileUniqueId: text("media_file_unique_id"),
    note: text("note"),
    challengeDate: text("challenge_date").notNull(),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .notNull()
      .$defaultFn(() => new Date()),
    expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
  },
  (table) => [
    uniqueIndex("messaging_interaction_link_chat_idx").on(table.linkId, table.chatId),
    index("messaging_interaction_expiry_idx").on(table.expiresAt),
    check(
      "messaging_interaction_challenge",
      sql`(${table.state} in ('awaiting_photo', 'awaiting_photo_or_skip')) = (${table.challengeId} is not null)`,
    ),
    check(
      "messaging_interaction_choices",
      sql`(${table.state} in ('awaiting_challenge', 'awaiting_choice')) = (${table.choices} is not null)`,
    ),
    check(
      "messaging_interaction_media",
      sql`(${table.state} = 'awaiting_choice') = (${table.mediaFileId} is not null)`,
    ),
    check("messaging_interaction_expiry", sql`${table.expiresAt} > ${table.createdAt}`),
  ],
);

// Short-lived dedupe for albums and repeated bot updates.
export const messagingEvent = sqliteTable(
  "messaging_event",
  {
    id: text("id").primaryKey(),
    provider: text("provider").notNull(),
    eventId: text("event_id").notNull(),
    status: text("status", { enum: ["processing", "done", "failed"] }).notNull(),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (table) => [
    uniqueIndex("messaging_event_provider_event_idx").on(table.provider, table.eventId),
    index("messaging_event_expiry_idx").on(table.createdAt),
  ],
);

export const participant = sqliteTable(
  "participant",
  {
    id: text("id").primaryKey(),
    challengeId: text("challenge_id")
      .notNull()
      .references(() => challenge.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    joinedAt: integer("joined_at", { mode: "timestamp_ms" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (table) => [
    uniqueIndex("participant_challenge_user_idx").on(table.challengeId, table.userId),
    index("participant_user_id_idx").on(table.userId),
  ],
);

export const checkIn = sqliteTable(
  "check_in",
  {
    id: text("id").primaryKey(),
    participantId: text("participant_id")
      .notNull()
      .references(() => participant.id, { onDelete: "cascade" }),
    note: text("note"),
    attachmentKey: text("attachment_key"),
    challengeDate: text("challenge_date").notNull(),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (table) => [
    uniqueIndex("check_in_participant_date_idx").on(table.participantId, table.challengeDate),
  ],
);

export const session = sqliteTable(
  "session",
  {
    id: text("id").primaryKey(),
    expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
    token: text("token").notNull().unique(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    ...timestamps,
  },
  (table) => [index("session_user_id_idx").on(table.userId)],
);

export const account = sqliteTable(
  "account",
  {
    id: text("id").primaryKey(),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: integer("access_token_expires_at", { mode: "timestamp_ms" }),
    refreshTokenExpiresAt: integer("refresh_token_expires_at", { mode: "timestamp_ms" }),
    scope: text("scope"),
    password: text("password"),
    ...timestamps,
  },
  (table) => [
    index("account_user_id_idx").on(table.userId),
    uniqueIndex("account_provider_idx").on(table.providerId, table.accountId),
  ],
);

export const verification = sqliteTable(
  "verification",
  {
    id: text("id").primaryKey(),
    identifier: text("identifier").notNull(),
    value: text("value").notNull(),
    expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
    ...timestamps,
  },
  (table) => [index("verification_identifier_idx").on(table.identifier)],
);
