import { recordCheckIn } from "../lib/check-in.server";
import { CHECK_IN_ATTACHMENT_MAX_BYTES } from "../lib/check-in-image";
import {
  CHECK_IN_NOTE_MAX_LENGTH,
  chooseChallengeTarget,
  chooseCheckInTarget,
  type CheckInChallenge,
  type CheckInErrorCode,
  type CheckInMembership,
} from "../lib/check-in-rules";
import {
  formatChallengeDate,
  formatChallengeDay,
  formatChallengeEndDate,
  getCurrentChallengeDate,
  getElapsedChallengeDays,
} from "../lib/challenge-format";
import { loadStandings } from "../lib/standings.server";
import { loadJoinedChallenges } from "./check-in-challenges";
import {
  beginEvent,
  consumeInteraction,
  createInteraction,
  deleteInteraction,
  finishEvent,
  getInteraction,
  getInteractionExpiry,
  getInteractionForChat,
  transitionToPhoto,
  wasInteractionUsed,
  type MessagingInteraction,
} from "./interactions";
import { getLink, getLinkBySender, type SenderLink } from "./links";
import {
  answerCallbackQuery,
  clearReplyMarkup,
  downloadFile,
  editMessageText,
  editRichMessageText,
  getFile,
  sendMessage,
  sendRichMessage,
  type TelegramReply,
} from "./telegram-api";
import type { TelegramEnv } from "./telegram-env";
import type { TelegramCallbackQuery, TelegramMessage } from "./telegram-updates";

export type FlowResult = { retryable: boolean };

type SelectedMedia = {
  fileId: string;
  fileUniqueId: string;
  fileSize?: number;
};

type MediaDownload =
  | { ok: true; bytes: Uint8Array }
  | { ok: false; reply: string; tooLarge: boolean };

type ParsedCallbackData =
  | { action: "pick"; id: string; index: number }
  | { action: "skip"; id: string }
  | { action: "cancel"; id: string };

const allowedDocumentTypes = new Set(["image/jpeg", "image/png", "image/webp"]);

function websiteUrl(env: TelegramEnv) {
  return new URL("/challenges", env.BETTER_AUTH_URL).href;
}

function challengeUrl(env: TelegramEnv, challengeId: string) {
  return new URL(`/challenges/${encodeURIComponent(challengeId)}`, env.BETTER_AUTH_URL).href;
}

function linkInstructions(env: TelegramEnv) {
  return `Connect Telegram first: sign in at ${websiteUrl(env)}, open the account menu, and select Connect Telegram. Send /help for instructions.`;
}

const disconnectedCopy = "Telegram is no longer connected. Reconnect in Spite Club.";
const earlierDayCopy = "That photo is from an earlier day. Send a new one.";
const expiredCopy = "That Check-in expired. Send /checkin to start again.";
const leaderboardExpiredCopy = "That request expired. Send /leaderboard to start again.";
// Both commands use awaiting_challenge. Check-in IDs are plain UUIDs.
const leaderboardIdPrefix = "lb-";
const invalidSelectionCopy = "That selection is not valid.";
const alreadyUsedCopy = "That selection was already used.";

async function isLinkActive(env: TelegramEnv, userId: string) {
  return (await getLink(env.DB, { userId, provider: "telegram" })) !== null;
}

function noChallengesCopy(env: TelegramEnv) {
  return `You have not joined any Challenges. Browse Challenges: ${websiteUrl(env)}`;
}

function notStartedCopy(challenges: readonly CheckInChallenge[]) {
  if (challenges.length === 1) {
    const [only] = challenges;
    return `${only.name} starts on ${formatChallengeDate(only.startDate)}.`;
  }
  return "Your Challenges have not started yet.";
}

function endedCopy(challenges: readonly CheckInChallenge[]) {
  if (challenges.length === 1) {
    const [only] = challenges;
    return `${only.name} ended on ${formatChallengeEndDate(only.startDate, only.durationDays)}.`;
  }
  return "Your active Challenges have ended.";
}

function allDoneCopy(challenges: readonly CheckInChallenge[]) {
  if (challenges.length === 1) {
    const [only] = challenges;
    return `You already checked in for ${only.name} today.`;
  }
  return "You already checked in for all your active Challenges today.";
}

function escapeMarkdown(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/\s+/g, " ")
    .replace(/([\\`*_{}[\]()#+\-.!|~])/g, "\\$1");
}

async function showLeaderboard(
  env: TelegramEnv,
  chatId: number | string,
  challenge: CheckInChallenge,
  options: { messageId?: number } & ({ checkInDate: string } | { now: Date }),
): Promise<FlowResult> {
  const { messageId } = options;
  const standings = await loadStandings(env.DB, challenge.id);
  const name = escapeMarkdown(challenge.name);
  const { startDate, durationDays } = challenge;
  const markdown = [
    "checkInDate" in options
      ? `Checked in for ${name} · ${formatChallengeDay(options.checkInDate)} (IST).`
      : `Leaderboard for ${name} · Day ${getElapsedChallengeDays(startDate, durationDays, options.now) + 1} of ${durationDays}`,
    "",
    "| Rank | Participant | Check-ins |",
    "| ---: | :--- | ---: |",
    ...standings.map(
      (standing) => `| ${standing.rank} | ${escapeMarkdown(standing.name)} | ${standing.score} |`,
    ),
    "",
    `[View Challenge](${challengeUrl(env, challenge.id)})`,
  ].join("\n");

  if (messageId !== undefined) {
    const edited = await editRichMessageText(env.TELEGRAM_BOT_TOKEN, chatId, messageId, {
      markdown,
    });
    if (edited.ok) return { retryable: false };
  }
  const sent = await sendRichMessage(env.TELEGRAM_BOT_TOKEN, chatId, { markdown });
  if (messageId !== undefined) {
    // Best effort: take the stale buttons off the old prompt.
    await clearReplyMarkup(env.TELEGRAM_BOT_TOKEN, chatId, messageId);
  }
  return { retryable: !sent.ok && sent.retryable };
}

function failureCopy(env: TelegramEnv, code: CheckInErrorCode, challenge: CheckInChallenge) {
  switch (code) {
    case "not_joined":
      return `Join ${challenge.name} first: ${challengeUrl(env, challenge.id)}`;
    case "before_start":
      return `${challenge.name} starts on ${formatChallengeDate(challenge.startDate)}.`;
    case "after_end":
      return `${challenge.name} ended on ${formatChallengeEndDate(challenge.startDate, challenge.durationDays)}.`;
    case "already_checked_in":
      return `You already checked in for ${challenge.name} today.`;
    case "attachment_required":
      return `${challenge.name} requires a photo. Send one here to check in.`;
    case "note_too_long":
      return "Note must be 1,000 characters or fewer. Send the photo again with a shorter note.";
    case "image_too_large":
      return "Send an image 5 MB or smaller.";
    case "invalid_image":
      return "Send a JPEG, PNG, or WebP image.";
    case "storage_failed":
      return "We could not save your photo. Please try again.";
    case "save_failed":
      return "We could not save your Check-in. Please try again.";
  }
}

function isChallengePicker(interaction: MessagingInteraction) {
  return interaction.state === "awaiting_challenge" || interaction.state === "awaiting_choice";
}

function pendingCopy(interaction: MessagingInteraction) {
  if (isChallengePicker(interaction)) {
    return "Finish choosing a Challenge or send /cancel.";
  }
  return "Finish your Check-in or send /cancel.";
}

function resolvesInteraction(code: CheckInErrorCode) {
  return (
    code === "already_checked_in" ||
    code === "not_joined" ||
    code === "before_start" ||
    code === "after_end"
  );
}

function transientFailure(code: CheckInErrorCode) {
  return code === "storage_failed" || code === "save_failed";
}

function challengePrompt(challenge: CheckInChallenge, interactionId: string): TelegramReply {
  if (challenge.attachmentRequired) {
    return { text: `${challenge.name} requires a photo. Send one here to check in.` };
  }
  return {
    text: `${challenge.name}: send a photo, or tap Check in without a photo.`,
    keyboard: [[{ text: "Check in without a photo", callback_data: `skip:${interactionId}` }]],
  };
}

function challengeKeyboard(interactionId: string, challenges: readonly CheckInChallenge[]) {
  return [
    ...challenges.map((challenge, index) => [
      { text: challenge.name, callback_data: `pick:${interactionId}:${index}` },
    ]),
    [{ text: "Cancel", callback_data: `cancel:${interactionId}` }],
  ];
}

async function sendReply(
  env: TelegramEnv,
  chatId: number | string,
  reply: TelegramReply,
): Promise<FlowResult> {
  const result = await sendMessage(env.TELEGRAM_BOT_TOKEN, chatId, reply);
  return { retryable: !result.ok && result.retryable };
}

function sendText(env: TelegramEnv, chatId: number | string, text: string): Promise<FlowResult> {
  return sendReply(env, chatId, { text });
}

async function editOrSend(
  env: TelegramEnv,
  chatId: number | string,
  messageId: number,
  reply: TelegramReply,
): Promise<FlowResult> {
  const edited = await editMessageText(env.TELEGRAM_BOT_TOKEN, chatId, messageId, reply);
  if (edited.ok) return { retryable: false };
  const sent = await sendReply(env, chatId, reply);
  // Best effort: take the stale buttons off the old prompt.
  await clearReplyMarkup(env.TELEGRAM_BOT_TOKEN, chatId, messageId);
  return sent;
}

function parseCallbackData(data: string | undefined): ParsedCallbackData | null {
  if (!data) return null;
  const parts = data.split(":");
  if (!parts[1]) return null;
  if (parts.length === 3 && parts[0] === "pick" && /^\d+$/.test(parts[2])) {
    return { action: "pick", id: parts[1], index: Number(parts[2]) };
  }
  if (parts.length === 2 && (parts[0] === "skip" || parts[0] === "cancel")) {
    return { action: parts[0], id: parts[1] };
  }
  return null;
}

function selectMedia(
  message: TelegramMessage,
): { ok: true; media: SelectedMedia } | { ok: false; reply: string } | null {
  if (message.photo) {
    const sizes = [...message.photo].sort(
      (left, right) =>
        (right.width ?? 0) * (right.height ?? 0) - (left.width ?? 0) * (left.height ?? 0) ||
        (right.file_size ?? 0) - (left.file_size ?? 0),
    );
    const selected = sizes.find(
      (size) => size.file_size === undefined || size.file_size <= CHECK_IN_ATTACHMENT_MAX_BYTES,
    );
    if (!selected) return { ok: false, reply: "Send an image 5 MB or smaller." };
    return {
      ok: true,
      media: {
        fileId: selected.file_id,
        fileUniqueId: selected.file_unique_id,
        fileSize: selected.file_size,
      },
    };
  }

  const document = message.document;
  if (!document) return null;
  if (!document.mime_type || !allowedDocumentTypes.has(document.mime_type.toLowerCase())) {
    return { ok: false, reply: "Send a JPEG, PNG, or WebP image." };
  }
  if (document.file_size !== undefined && document.file_size > CHECK_IN_ATTACHMENT_MAX_BYTES) {
    return { ok: false, reply: "Send an image 5 MB or smaller." };
  }
  return {
    ok: true,
    media: {
      fileId: document.file_id,
      fileUniqueId: document.file_unique_id,
      fileSize: document.file_size,
    },
  };
}

async function downloadMedia(env: TelegramEnv, media: SelectedMedia): Promise<MediaDownload> {
  const file = await getFile(env.TELEGRAM_BOT_TOKEN, media.fileId);
  if (!file.ok || !file.result.file_path) {
    return {
      ok: false,
      reply: "We could not download that photo. Send it again.",
      tooLarge: false,
    };
  }
  if (file.result.file_size && file.result.file_size > CHECK_IN_ATTACHMENT_MAX_BYTES) {
    return { ok: false, reply: "Send an image 5 MB or smaller.", tooLarge: true };
  }
  const downloaded = await downloadFile(
    env.TELEGRAM_BOT_TOKEN,
    file.result.file_path,
    CHECK_IN_ATTACHMENT_MAX_BYTES,
  );
  if (!downloaded.ok) {
    return downloaded.code === "too_large"
      ? { ok: false, reply: "Send an image 5 MB or smaller.", tooLarge: true }
      : {
          ok: false,
          reply: "We could not download that photo. Send it again.",
          tooLarge: false,
        };
  }
  return { ok: true, bytes: downloaded.bytes };
}

async function findMembership(
  env: TelegramEnv,
  userId: string,
  challengeDate: string,
  challengeId: string,
): Promise<CheckInMembership | null> {
  const memberships = await loadJoinedChallenges(env.DB, userId, challengeDate);
  return memberships.find((item) => item.challenge.id === challengeId) ?? null;
}

export async function handleMediaMessage(
  env: TelegramEnv,
  message: TelegramMessage,
): Promise<FlowResult> {
  const chatId = message.chat.id;
  const chatKey = String(chatId);

  const mediaGroupId = message.media_group_id;
  if (mediaGroupId) {
    const eventId = `album:${mediaGroupId}`;
    if (!(await beginEvent(env.DB, "telegram", eventId, Date.now()))) {
      return { retryable: false };
    }
    let result: FlowResult;
    try {
      const link = await getLinkBySender(env.DB, "telegram", String(message.from.id));
      result = await sendText(
        env,
        chatId,
        link ? "Send one photo at a time." : linkInstructions(env),
      );
    } catch (error) {
      await finishEvent(env.DB, "telegram", eventId, false).catch(() => undefined);
      throw error;
    }
    await finishEvent(env.DB, "telegram", eventId, !result.retryable);
    return result;
  }

  const link = await getLinkBySender(env.DB, "telegram", String(message.from.id));
  if (!link) return sendText(env, chatId, linkInstructions(env));

  const selected = selectMedia(message);
  if (!selected) return { retryable: false };
  if (!selected.ok) return sendText(env, chatId, selected.reply);

  const caption = message.caption?.trim() || null;
  if (caption && caption.length > CHECK_IN_NOTE_MAX_LENGTH) {
    return sendText(
      env,
      chatId,
      "Note must be 1,000 characters or fewer. Send the photo again with a shorter note.",
    );
  }

  const now = new Date();
  const nowMs = now.getTime();
  const today = getCurrentChallengeDate(now);
  const photoTime = new Date(Math.min(message.date * 1000, nowMs));
  const photoDate = getCurrentChallengeDate(photoTime);

  const pending = await getInteractionForChat(env.DB, link.id, chatKey, nowMs);
  if (pending && isChallengePicker(pending)) return sendText(env, chatId, pendingCopy(pending));

  if (
    pending &&
    (pending.state === "awaiting_photo" || pending.state === "awaiting_photo_or_skip")
  ) {
    if (pending.challengeDate !== photoDate) {
      return sendText(env, chatId, earlierDayCopy);
    }
    const challengeId = pending.challengeId;
    if (!challengeId) {
      await deleteInteraction(env.DB, pending.id);
      return sendText(env, chatId, "That Challenge is no longer available.");
    }
    const membership = await findMembership(env, link.userId, pending.challengeDate, challengeId);
    if (!membership) {
      await consumeInteraction(env.DB, "telegram", pending.id, nowMs);
      return sendText(env, chatId, "That Challenge is no longer available.");
    }
    const downloaded = await downloadMedia(env, selected.media);
    if (!downloaded.ok) return sendText(env, chatId, downloaded.reply);
    if (!(await isLinkActive(env, link.userId))) {
      await deleteInteraction(env.DB, pending.id);
      return sendText(env, chatId, disconnectedCopy);
    }
    const outcome = await recordCheckIn(env.DB, env.ATTACHMENTS, {
      userId: link.userId,
      challengeId,
      note: caption,
      image: downloaded.bytes,
      now,
      challengeDate: pending.challengeDate,
    });
    if (outcome.ok) {
      await consumeInteraction(env.DB, "telegram", pending.id, nowMs);
      return showLeaderboard(env, chatId, membership.challenge, {
        checkInDate: outcome.checkIn.challengeDate,
      });
    }
    if (resolvesInteraction(outcome.code)) {
      await consumeInteraction(env.DB, "telegram", pending.id, nowMs);
    }
    const result = await sendText(
      env,
      chatId,
      failureCopy(env, outcome.code, membership.challenge),
    );
    return transientFailure(outcome.code) ? { retryable: true } : result;
  }

  if (photoDate < today) return sendText(env, chatId, earlierDayCopy);

  const memberships = await loadJoinedChallenges(env.DB, link.userId, photoDate);
  const target = chooseCheckInTarget(memberships, photoDate);
  if (target.kind === "none") return sendText(env, chatId, noChallengesCopy(env));
  if (target.kind === "not_started") {
    return sendText(env, chatId, notStartedCopy(target.challenges));
  }
  if (target.kind === "ended") return sendText(env, chatId, endedCopy(target.challenges));
  if (target.kind === "all_done") return sendText(env, chatId, allDoneCopy(target.challenges));

  if (target.kind === "auto") {
    const downloaded = await downloadMedia(env, selected.media);
    if (!downloaded.ok) return sendText(env, chatId, downloaded.reply);
    if (!(await isLinkActive(env, link.userId))) {
      return sendText(env, chatId, disconnectedCopy);
    }
    const outcome = await recordCheckIn(env.DB, env.ATTACHMENTS, {
      userId: link.userId,
      challengeId: target.challenge.id,
      note: caption,
      image: downloaded.bytes,
      now,
      challengeDate: photoDate,
    });
    if (outcome.ok) {
      return showLeaderboard(env, chatId, target.challenge, {
        checkInDate: outcome.checkIn.challengeDate,
      });
    }
    const result = await sendText(env, chatId, failureCopy(env, outcome.code, target.challenge));
    return transientFailure(outcome.code) ? { retryable: true } : result;
  }

  const expiresAt = getInteractionExpiry(now, photoDate);
  if (expiresAt.getTime() <= nowMs) {
    return sendText(env, chatId, earlierDayCopy);
  }
  const id = crypto.randomUUID();
  const created = await createInteraction(env.DB, {
    id,
    linkId: link.id,
    provider: "telegram",
    chatId: chatKey,
    state: "awaiting_choice",
    choices: target.challenges.map((challenge) => challenge.id),
    mediaFileId: selected.media.fileId,
    mediaFileUniqueId: selected.media.fileUniqueId,
    note: caption,
    challengeDate: photoDate,
    createdAt: nowMs,
    expiresAt: expiresAt.getTime(),
  });
  if (!created) {
    const existing = await getInteractionForChat(env.DB, link.id, chatKey, nowMs);
    return sendText(env, chatId, existing ? pendingCopy(existing) : "Please try again.");
  }
  return sendReply(env, chatId, {
    text: "Which Challenge is this for?",
    keyboard: challengeKeyboard(id, target.challenges),
  });
}

export async function handleChallengeCommand(
  env: TelegramEnv,
  message: TelegramMessage,
  command: "checkin" | "leaderboard",
): Promise<FlowResult> {
  const chatId = message.chat.id;
  const chatKey = String(chatId);
  const link = await getLinkBySender(env.DB, "telegram", String(message.from.id));
  if (!link) return sendText(env, chatId, linkInstructions(env));

  const now = new Date();
  const nowMs = now.getTime();
  const existing = await getInteractionForChat(env.DB, link.id, chatKey, nowMs);
  if (existing) return sendText(env, chatId, pendingCopy(existing));

  const challengeDate = getCurrentChallengeDate(now);
  const memberships = await loadJoinedChallenges(env.DB, link.userId, challengeDate);
  const target = chooseChallengeTarget(memberships, challengeDate, command);
  if (target.kind === "none") return sendText(env, chatId, noChallengesCopy(env));
  if (target.kind === "not_started") {
    return sendText(env, chatId, notStartedCopy(target.challenges));
  }
  if (target.kind === "ended") return sendText(env, chatId, endedCopy(target.challenges));
  if (target.kind === "all_done") return sendText(env, chatId, allDoneCopy(target.challenges));

  const leaderboard = command === "leaderboard";
  if (leaderboard && target.kind === "auto") {
    return showLeaderboard(env, chatId, target.challenge, { now });
  }

  const expiresAt = getInteractionExpiry(now, challengeDate);
  if (expiresAt.getTime() <= nowMs) {
    return sendText(env, chatId, leaderboard ? leaderboardExpiredCopy : expiredCopy);
  }
  const id = `${leaderboard ? leaderboardIdPrefix : ""}${crypto.randomUUID()}`;

  if (target.kind === "auto") {
    const state = target.challenge.attachmentRequired ? "awaiting_photo" : "awaiting_photo_or_skip";
    const created = await createInteraction(env.DB, {
      id,
      linkId: link.id,
      provider: "telegram",
      chatId: chatKey,
      state,
      challengeId: target.challenge.id,
      challengeDate,
      createdAt: nowMs,
      expiresAt: expiresAt.getTime(),
    });
    if (!created) {
      const race = await getInteractionForChat(env.DB, link.id, chatKey, nowMs);
      return sendText(env, chatId, race ? pendingCopy(race) : "Please try again.");
    }
    return sendReply(env, chatId, challengePrompt(target.challenge, id));
  }

  const created = await createInteraction(env.DB, {
    id,
    linkId: link.id,
    provider: "telegram",
    chatId: chatKey,
    state: "awaiting_challenge",
    choices: target.challenges.map((challenge) => challenge.id),
    challengeDate,
    createdAt: nowMs,
    expiresAt: expiresAt.getTime(),
  });
  if (!created) {
    const race = await getInteractionForChat(env.DB, link.id, chatKey, nowMs);
    return sendText(env, chatId, race ? pendingCopy(race) : "Please try again.");
  }
  const sent = await sendMessage(env.TELEGRAM_BOT_TOKEN, chatId, {
    text: leaderboard
      ? "Which Challenge leaderboard do you want to view?"
      : "Which Challenge do you want to check in to?",
    keyboard: challengeKeyboard(id, target.challenges),
  });
  // A failed prompt must not block the next command or Telegram's retry.
  if (!sent.ok) await deleteInteraction(env.DB, id);
  return { retryable: !sent.ok && sent.retryable };
}

export async function handleCancelCommand(
  env: TelegramEnv,
  message: TelegramMessage,
): Promise<FlowResult> {
  const chatId = message.chat.id;
  const link = await getLinkBySender(env.DB, "telegram", String(message.from.id));
  if (!link) return sendText(env, chatId, linkInstructions(env));
  const pending = await getInteractionForChat(env.DB, link.id, String(chatId), Date.now());
  if (!pending) return sendText(env, chatId, "Nothing to cancel.");
  await consumeInteraction(env.DB, "telegram", pending.id, Date.now());
  return sendText(env, chatId, "Cancelled.");
}

export async function handleOtherMessage(
  env: TelegramEnv,
  message: TelegramMessage,
): Promise<FlowResult> {
  const chatId = message.chat.id;
  const link = await getLinkBySender(env.DB, "telegram", String(message.from.id));
  if (!link) {
    return sendText(
      env,
      chatId,
      "I can help you connect or disconnect Telegram. Send /help for instructions.",
    );
  }
  return sendText(
    env,
    chatId,
    "Send /checkin or a photo to check in. Send /leaderboard to view standings. Send /help to see all commands.",
  );
}

function callbackActionValid(interaction: MessagingInteraction, data: ParsedCallbackData): boolean {
  if (data.action === "cancel") return true;
  if (data.action === "skip") {
    return interaction.state === "awaiting_photo" || interaction.state === "awaiting_photo_or_skip";
  }
  if (!isChallengePicker(interaction)) return false;
  return Number.isInteger(data.index) && data.index >= 0 && data.index < interaction.choices.length;
}

export async function handleChallengeCallback(
  env: TelegramEnv,
  callback: TelegramCallbackQuery,
): Promise<FlowResult> {
  const now = new Date();
  const nowMs = now.getTime();
  const chatId = callback.message.chat.id;
  const chatKey = String(chatId);
  const messageId = callback.message.message_id;
  const data = parseCallbackData(callback.data);

  if (!data) {
    await answerCallbackQuery(env.TELEGRAM_BOT_TOKEN, callback.id, invalidSelectionCopy);
    return { retryable: false };
  }
  const link = await getLinkBySender(env.DB, "telegram", String(callback.from.id));
  if (!link) {
    await answerCallbackQuery(env.TELEGRAM_BOT_TOKEN, callback.id, "Connect Telegram first.");
    return { retryable: false };
  }
  const interaction = await getInteraction(env.DB, data.id, nowMs);
  if (!interaction) {
    const used = await wasInteractionUsed(env.DB, "telegram", data.id);
    await deleteInteraction(env.DB, data.id);
    if (used) {
      await answerCallbackQuery(env.TELEGRAM_BOT_TOKEN, callback.id, alreadyUsedCopy);
      return { retryable: false };
    }
    await answerCallbackQuery(env.TELEGRAM_BOT_TOKEN, callback.id, "That selection expired.");
    return editOrSend(env, chatId, messageId, {
      text: data.id.startsWith(leaderboardIdPrefix) ? leaderboardExpiredCopy : expiredCopy,
    });
  }
  if (
    interaction.linkId !== link.id ||
    interaction.chatId !== chatKey ||
    interaction.provider !== "telegram"
  ) {
    await answerCallbackQuery(env.TELEGRAM_BOT_TOKEN, callback.id, invalidSelectionCopy);
    return { retryable: false };
  }
  if (!callbackActionValid(interaction, data)) {
    await answerCallbackQuery(env.TELEGRAM_BOT_TOKEN, callback.id, invalidSelectionCopy);
    return { retryable: false };
  }

  await answerCallbackQuery(env.TELEGRAM_BOT_TOKEN, callback.id);

  if (data.action === "cancel") {
    const consumed = await consumeInteraction(env.DB, "telegram", interaction.id, nowMs);
    if (!consumed) return { retryable: false };
    return editOrSend(env, chatId, messageId, { text: "Cancelled." });
  }
  if (data.action === "skip") {
    return skipInteraction(env, link, interaction, chatId, messageId, now);
  }
  return pickInteraction(env, link, interaction, data.index, chatId, messageId, now);
}

async function skipInteraction(
  env: TelegramEnv,
  link: SenderLink,
  interaction: MessagingInteraction,
  chatId: number,
  messageId: number,
  now: Date,
): Promise<FlowResult> {
  const challengeId = interaction.challengeId;
  if (!challengeId) {
    await deleteInteraction(env.DB, interaction.id);
    return editOrSend(env, chatId, messageId, { text: "That Challenge is no longer available." });
  }
  const membership = await findMembership(env, link.userId, interaction.challengeDate, challengeId);
  if (!membership) {
    await consumeInteraction(env.DB, "telegram", interaction.id, now.getTime());
    return editOrSend(env, chatId, messageId, { text: "That Challenge is no longer available." });
  }
  if (interaction.state === "awaiting_photo") {
    // This Challenge requires a photo. Keep the interaction so a photo can
    // still complete it.
    return editOrSend(env, chatId, messageId, {
      text: `${membership.challenge.name} requires a photo. Send one here to check in.`,
    });
  }
  if (!(await isLinkActive(env, link.userId))) {
    await deleteInteraction(env.DB, interaction.id);
    return editOrSend(env, chatId, messageId, { text: disconnectedCopy });
  }

  const target = chooseCheckInTarget([membership], interaction.challengeDate);
  if (target.kind === "all_done") {
    await consumeInteraction(env.DB, "telegram", interaction.id, now.getTime());
    return editOrSend(env, chatId, messageId, {
      text: `You already checked in for ${membership.challenge.name} today.`,
    });
  }
  if (target.kind === "not_started") {
    await consumeInteraction(env.DB, "telegram", interaction.id, now.getTime());
    return editOrSend(env, chatId, messageId, { text: notStartedCopy([membership.challenge]) });
  }
  if (target.kind === "ended") {
    await consumeInteraction(env.DB, "telegram", interaction.id, now.getTime());
    return editOrSend(env, chatId, messageId, { text: endedCopy([membership.challenge]) });
  }
  if (target.kind !== "auto") {
    await consumeInteraction(env.DB, "telegram", interaction.id, now.getTime());
    return editOrSend(env, chatId, messageId, { text: "That Challenge is no longer available." });
  }

  const outcome = await recordCheckIn(env.DB, env.ATTACHMENTS, {
    userId: link.userId,
    challengeId,
    note: null,
    image: null,
    now,
    challengeDate: interaction.challengeDate,
  });
  if (outcome.ok) {
    await consumeInteraction(env.DB, "telegram", interaction.id, now.getTime());
    return showLeaderboard(env, chatId, membership.challenge, {
      messageId,
      checkInDate: outcome.checkIn.challengeDate,
    });
  }
  if (outcome.code === "attachment_required") {
    // The Challenge now requires a photo. Keep the interaction for one.
    return editOrSend(env, chatId, messageId, {
      text: `${membership.challenge.name} requires a photo. Send one here to check in.`,
    });
  }
  if (transientFailure(outcome.code)) {
    await sendText(env, chatId, failureCopy(env, outcome.code, membership.challenge));
    return { retryable: true };
  }
  await consumeInteraction(env.DB, "telegram", interaction.id, now.getTime());
  return editOrSend(env, chatId, messageId, {
    text: failureCopy(env, outcome.code, membership.challenge),
  });
}

async function pickInteraction(
  env: TelegramEnv,
  link: SenderLink,
  interaction: MessagingInteraction,
  index: number,
  chatId: number,
  messageId: number,
  now: Date,
): Promise<FlowResult> {
  const challengeId = interaction.choices[index];
  if (!challengeId) {
    return editOrSend(env, chatId, messageId, { text: invalidSelectionCopy });
  }
  const membership = await findMembership(env, link.userId, interaction.challengeDate, challengeId);
  if (!membership) {
    await consumeInteraction(env.DB, "telegram", interaction.id, now.getTime());
    return editOrSend(env, chatId, messageId, { text: "That Challenge is no longer available." });
  }
  const leaderboard = interaction.id.startsWith(leaderboardIdPrefix);
  const target = chooseChallengeTarget(
    [membership],
    interaction.challengeDate,
    leaderboard ? "leaderboard" : "checkin",
  );
  if (target.kind === "all_done") {
    await consumeInteraction(env.DB, "telegram", interaction.id, now.getTime());
    return editOrSend(env, chatId, messageId, {
      text: `You already checked in for ${membership.challenge.name} today.`,
    });
  }
  if (target.kind === "not_started") {
    await consumeInteraction(env.DB, "telegram", interaction.id, now.getTime());
    return editOrSend(env, chatId, messageId, { text: notStartedCopy([membership.challenge]) });
  }
  if (target.kind === "ended") {
    await consumeInteraction(env.DB, "telegram", interaction.id, now.getTime());
    return editOrSend(env, chatId, messageId, { text: endedCopy([membership.challenge]) });
  }
  if (target.kind !== "auto") {
    await consumeInteraction(env.DB, "telegram", interaction.id, now.getTime());
    return editOrSend(env, chatId, messageId, { text: "That Challenge is no longer available." });
  }

  if (leaderboard) {
    const consumed = await consumeInteraction(env.DB, "telegram", interaction.id, now.getTime());
    if (!consumed) return { retryable: false };
    return showLeaderboard(env, chatId, target.challenge, { messageId, now });
  }

  if (interaction.state === "awaiting_challenge") {
    const expectedState = membership.challenge.attachmentRequired
      ? "awaiting_photo"
      : "awaiting_photo_or_skip";
    const transitioned = await transitionToPhoto(
      env.DB,
      interaction.id,
      expectedState,
      challengeId,
      now.getTime(),
    );
    if (!transitioned) {
      const current = await getInteraction(env.DB, interaction.id, now.getTime());
      if (current || (await wasInteractionUsed(env.DB, "telegram", interaction.id))) {
        return { retryable: false };
      }
      await deleteInteraction(env.DB, interaction.id);
      return editOrSend(env, chatId, messageId, { text: expiredCopy });
    }
    return editOrSend(
      env,
      chatId,
      messageId,
      challengePrompt(membership.challenge, interaction.id),
    );
  }

  if (!(await isLinkActive(env, link.userId))) {
    await deleteInteraction(env.DB, interaction.id);
    return editOrSend(env, chatId, messageId, { text: disconnectedCopy });
  }
  const mediaFileId = interaction.mediaFileId;
  if (!mediaFileId) {
    await consumeInteraction(env.DB, "telegram", interaction.id, now.getTime());
    return editOrSend(env, chatId, messageId, {
      text: "That photo is no longer available. Send a new one.",
    });
  }
  const downloaded = await downloadMedia(env, {
    fileId: mediaFileId,
    fileUniqueId: interaction.mediaFileUniqueId ?? mediaFileId,
  });
  if (!downloaded.ok) {
    if (downloaded.tooLarge) {
      await consumeInteraction(env.DB, "telegram", interaction.id, now.getTime());
      return editOrSend(env, chatId, messageId, { text: downloaded.reply });
    }
    return sendText(env, chatId, downloaded.reply);
  }

  const outcome = await recordCheckIn(env.DB, env.ATTACHMENTS, {
    userId: link.userId,
    challengeId,
    note: interaction.note,
    image: downloaded.bytes,
    now,
    challengeDate: interaction.challengeDate,
  });
  if (outcome.ok) {
    await consumeInteraction(env.DB, "telegram", interaction.id, now.getTime());
    return showLeaderboard(env, chatId, membership.challenge, {
      messageId,
      checkInDate: outcome.checkIn.challengeDate,
    });
  }
  if (transientFailure(outcome.code)) {
    await sendText(env, chatId, failureCopy(env, outcome.code, membership.challenge));
    return { retryable: true };
  }
  await consumeInteraction(env.DB, "telegram", interaction.id, now.getTime());
  return editOrSend(env, chatId, messageId, {
    text: failureCopy(env, outcome.code, membership.challenge),
  });
}
