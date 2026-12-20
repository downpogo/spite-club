import { z } from "zod";
import { claimLink, disconnectLink, getLinkBySender } from "./links";
import {
  handleCancelCommand,
  handleCheckInCallback,
  handleCheckInCommand,
  handleMediaMessage,
  handleOtherMessage,
  type FlowResult,
} from "./telegram-check-in";
import { sendMessage, type TelegramReply } from "./telegram-api";
import { telegramCommands } from "./telegram-commands";
import type { TelegramEnv } from "./telegram-env";
import { telegramUpdateSchema, type TelegramMessage } from "./telegram-updates";

const commandList = telegramCommands
  .map(({ command, description }) => `/${command} — ${description}`)
  .join("\n");

type ParsedCommand = { name: string; argument?: string } | "ignore" | null;

function parseCommand(text: string | undefined, botUsername: string): ParsedCommand {
  const match = text?.trim().match(/^\/([a-z0-9_]+)(?:@([a-zA-Z0-9_]+))?(?:\s+(.+))?$/s);
  if (!match) return null;
  const [, name, target, argument] = match;
  if (target && target.toLowerCase() !== botUsername.toLowerCase()) return "ignore";
  return { name: name.toLowerCase(), argument };
}

async function guidance(env: TelegramEnv, senderId: string, showHelp: boolean) {
  const linked = await getLinkBySender(env.DB, "telegram", senderId);
  const website = new URL("/challenges", env.BETTER_AUTH_URL).href;
  const instructions = linked
    ? [
        "Telegram is connected to Spite Club.",
        "",
        "Send /checkin or a photo to check in.",
        "Some Challenges require a photo.",
        "",
        `Manage Challenges: ${website}`,
      ].join("\n")
    : [
        "Connect Telegram to Spite Club",
        `1. Sign in at ${website}`,
        "2. Select Connect Telegram in your account menu.",
        "3. Open Telegram and tap Start. Enter the 6-digit code in Spite Club.",
        "",
        "The link expires in 5 minutes. Keep your code private.",
      ].join("\n");
  return `${instructions}\n\n${showHelp ? commandList : "Send /help to see all commands."}`;
}

async function sendReply(
  env: TelegramEnv,
  chatId: number | string,
  reply: TelegramReply,
): Promise<FlowResult> {
  const result = await sendMessage(env.TELEGRAM_BOT_TOKEN, chatId, reply);
  return { retryable: !result.ok && result.retryable };
}

async function replyFor(env: TelegramEnv, message: TelegramMessage): Promise<FlowResult | null> {
  if (message.edit_date) return null;
  const externalUserId = String(message.from.id);
  const chatId = message.chat.id;
  const parsed = parseCommand(message.text, env.TELEGRAM_BOT_USERNAME);
  if (parsed === "ignore") return null;

  if (parsed) {
    const { name, argument } = parsed;
    if (name === "help" || (name === "start" && !argument)) {
      return sendReply(env, chatId, {
        text: await guidance(env, externalUserId, name === "help"),
      });
    }
    if (name === "unlink" && !argument) {
      const link = await env.DB.prepare(`SELECT id, user_id AS userId FROM messaging_link
        WHERE provider = 'telegram' AND external_user_id = ? AND linked_at < ?`)
        .bind(externalUserId, (message.date + 1) * 1000)
        .first<{ id: string; userId: string }>();
      if (
        link &&
        (await disconnectLink(env.DB, { provider: "telegram", userId: link.userId }, link.id))
      ) {
        return sendReply(env, chatId, {
          text: "Telegram disconnected. Your Challenges and Check-ins are unchanged.",
        });
      }
      return sendReply(env, chatId, { text: "No matching Spite Club connection found." });
    }
    if (name === "start" && argument) {
      if (!z.uuid().safeParse(argument).success) {
        return sendReply(env, chatId, {
          text: "This link is unavailable. Check your Telegram connection in the Spite Club account menu.",
        });
      }
      const code = await claimLink(
        env.DB,
        env.MESSAGING_LINK_SECRET,
        {
          provider: "telegram",
          externalUserId,
          displayName: message.from.username ? `@${message.from.username}` : null,
        },
        argument,
      );
      return sendReply(env, chatId, {
        text: code
          ? `Your Spite Club code is ${code}. Enter it in Spite Club within 5 minutes. Never share this code.`
          : "This link is unavailable. Check your Telegram connection in the Spite Club account menu.",
      });
    }
    if (name === "checkin") return handleCheckInCommand(env, message);
    if (name === "cancel") return handleCancelCommand(env, message);
  }

  if (message.photo || message.document) return handleMediaMessage(env, message);
  return handleOtherMessage(env, message);
}

export async function handleTelegramWebhook(request: Request, env: TelegramEnv) {
  if (!env.TELEGRAM_BOT_USERNAME) {
    return new Response(null, { status: 404 });
  }
  if (
    !env.TELEGRAM_WEBHOOK_SECRET ||
    request.headers.get("X-Telegram-Bot-Api-Secret-Token") !== env.TELEGRAM_WEBHOOK_SECRET
  ) {
    return new Response(null, { status: 403 });
  }
  const update = telegramUpdateSchema.safeParse(await request.json().catch(() => null));
  if (!update.success) return new Response(null, { status: 204 });
  try {
    const flow =
      "message" in update.data
        ? await replyFor(env, update.data.message)
        : await handleCheckInCallback(env, update.data.callback_query);
    return new Response(null, { status: flow?.retryable ? 503 : 204 });
  } catch {
    // Telegram can redeliver this update. Never log a token-bearing request URL.
    return new Response(null, { status: 503 });
  }
}
