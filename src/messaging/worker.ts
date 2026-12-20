import type { InferEnv } from "@alchemy.run/cloudflare";
import { z } from "zod";
import type { Messaging } from "../../alchemy.run";
import { claimLink, disconnectLink } from "./links";

type Env = InferEnv<typeof Messaging>;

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

async function replyFor(env: Env, message: z.infer<typeof privateMessage>["message"]) {
  const externalUserId = String(message.from.id);
  const command = message.text?.trim();
  if (command === "/unlink") {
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

  const token = command?.match(/^\/start ([a-f0-9-]{36})$/)?.[1];
  if (token) {
    const code = await claimLink(
      env.DB,
      env.MESSAGING_LINK_SECRET,
      {
        provider: "telegram",
        externalUserId,
        displayName: message.from.username ? `@${message.from.username}` : null,
      },
      token,
    );
    return code
      ? `Your Spite Club code is ${code}. Enter it in Spite Club within 5 minutes. Never share this code.`
      : "This link is unavailable. Check your Telegram connection in the Spite Club account menu.";
  }
  return "To connect, select Connect Telegram in your Spite Club account menu. To disconnect, send /unlink.";
}

export default {
  async fetch(request: Request, env: Env) {
    if (new URL(request.url).pathname !== "/telegram" || request.method !== "POST") {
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
      const response = await fetch(
        `https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/sendMessage`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ chat_id: message.chat.id, text }),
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
  },
} satisfies ExportedHandler<Env>;
