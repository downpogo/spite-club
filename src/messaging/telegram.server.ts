import { z } from "zod";
import { claimLink, disconnectLink } from "./links";
import { telegramCommands } from "./telegram-commands";

type Env = Pick<
  Cloudflare.Env,
  | "DB"
  | "BETTER_AUTH_URL"
  | "TELEGRAM_BOT_USERNAME"
  | "TELEGRAM_BOT_TOKEN"
  | "TELEGRAM_WEBHOOK_SECRET"
  | "MESSAGING_LINK_SECRET"
>;

const privateMessage = z.object({
  message: z.object({
    date: z.int().positive(),
    chat: z.object({ type: z.literal("private"), id: z.int().positive() }),
    from: z.object({
      id: z.int().positive(),
      is_bot: z.literal(false),
      username: z.string().max(64).optional(),
    }),
    text: z.string().optional(),
  }),
});

const commandList = telegramCommands
  .map(({ command, description }) => `/${command} — ${description}`)
  .join("\n");

async function guidance(env: Env, senderId: string, showHelp: boolean) {
  const linked = await env.DB.prepare(
    "SELECT 1 FROM messaging_link WHERE provider = 'telegram' AND external_user_id = ?",
  )
    .bind(senderId)
    .first();
  const website = new URL("/challenges", env.BETTER_AUTH_URL).href;
  const instructions = linked
    ? `Telegram is connected to Spite Club.\n\nCheck in on the website: ${website}`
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

async function replyFor(env: Env, message: z.infer<typeof privateMessage>["message"]) {
  const externalUserId = String(message.from.id);
  const [, name, target, argument] =
    message.text?.trim().match(/^\/([a-z0-9_]+)(?:@([a-zA-Z0-9_]+))?(?:\s+(.+))?$/s) ?? [];
  if (target && target.toLowerCase() !== env.TELEGRAM_BOT_USERNAME.toLowerCase()) return null;
  if (name === "help" || (name === "start" && !argument)) {
    return guidance(env, externalUserId, name === "help");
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
      return "Telegram disconnected. Your Challenges and Check-ins are unchanged.";
    }
    return "No matching Spite Club connection found.";
  }

  if (name === "start" && argument && z.uuid().safeParse(argument).success) {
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
    return code
      ? `Your Spite Club code is ${code}. Enter it in Spite Club within 5 minutes. Never share this code.`
      : "This link is unavailable. Check your Telegram connection in the Spite Club account menu.";
  }
  return "I can help you connect or disconnect Telegram. Send /help for instructions.";
}

export async function handleTelegramWebhook(request: Request, env: Env) {
  if (!env.TELEGRAM_BOT_USERNAME) {
    return new Response(null, { status: 404 });
  }
  if (
    !env.TELEGRAM_WEBHOOK_SECRET ||
    request.headers.get("X-Telegram-Bot-Api-Secret-Token") !== env.TELEGRAM_WEBHOOK_SECRET
  ) {
    return new Response(null, { status: 403 });
  }
  const update = privateMessage.safeParse(await request.json().catch(() => null));
  if (!update.success) return new Response(null, { status: 204 });
  const { message } = update.data;
  try {
    const text = await replyFor(env, message);
    if (!text) return new Response(null, { status: 204 });
    const response = await fetch(
      `https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/sendMessage`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          chat_id: message.chat.id,
          text,
          link_preview_options: { is_disabled: true },
        }),
      },
    );
    // A blocked bot or deleted chat cannot receive a retry.
    if (response.status === 429 || response.status >= 500)
      return new Response(null, { status: 503 });
    return new Response(null, { status: 204 });
  } catch {
    // Telegram can redeliver this update. Never log a token-bearing request URL.
    return new Response(null, { status: 503 });
  }
}
