import { createServerFn } from "@tanstack/react-start";
import { getRequestHeaders, setResponseHeader } from "@tanstack/react-start/server";
import { env } from "cloudflare:workers";
import { z } from "zod";
import { getAuth } from "@/lib/auth.server";
import { beginLink, confirmLink, disconnectLink } from "@/messaging/links";

async function telegramIdentity() {
  setResponseHeader("Cache-Control", "private, no-store");
  const session = await getAuth().api.getSession({ headers: getRequestHeaders() });
  if (!session || !env.TELEGRAM_BOT_USERNAME || !env.MESSAGING_LINK_SECRET) {
    throw new Error("Telegram linking is unavailable.");
  }
  return { userId: session.user.id, provider: "telegram" };
}

export const startTelegramLink = createServerFn({ method: "POST" }).handler(async () => {
  const request = await beginLink(env.DB, await telegramIdentity());
  if (!request) return null;
  return {
    id: request.id,
    expiresAt: request.expiresAt,
    url: `https://t.me/${env.TELEGRAM_BOT_USERNAME}?start=${request.token}`,
  };
});

export const verifyTelegramLink = createServerFn({ method: "POST" })
  .validator(z.object({ requestId: z.uuid(), code: z.string().regex(/^\d{6}$/) }))
  .handler(async ({ data }) => {
    return confirmLink(
      env.DB,
      env.MESSAGING_LINK_SECRET,
      await telegramIdentity(),
      data.requestId,
      data.code,
    );
  });

export const disconnectTelegram = createServerFn({ method: "POST" })
  .validator(z.object({ linkId: z.uuid() }))
  .handler(async ({ data }) => {
    return disconnectLink(env.DB, await telegramIdentity(), data.linkId);
  });
