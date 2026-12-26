import { Agent } from "undici";

export type TelegramMenu = {
  username: string;
  url: string | undefined;
  commands: readonly { command: string; description: string }[];
};

const privateChats = { scope: { type: "all_private_chats" }, language_code: "" };
const allowedUpdates = ["message", "callback_query"];

// Node can abandon a slow IPv4 connection after 250 ms and try an unreachable
// IPv6 address. Give each address longer, only for Telegram setup and menu sync.
const dispatcher = new Agent({
  connections: 1,
  autoSelectFamily: true,
  autoSelectFamilyAttemptTimeout: 1500,
});

function hasAllowedUpdates(current: string[] | undefined) {
  return allowedUpdates.every((update) => current?.includes(update));
}

// Only explicit setup supplies a secret. Deployments must never move a webhook.
export async function configureTelegram(
  { username, url, commands }: TelegramMenu,
  token: string,
  webhookSecret?: string,
) {
  if (!url || !username || !token) throw new Error("Missing Telegram configuration.");
  const endpoint = new URL(url);
  if (
    endpoint.protocol !== "https:" ||
    endpoint.pathname !== "/" ||
    endpoint.search ||
    endpoint.hash ||
    endpoint.username ||
    endpoint.password
  ) {
    throw new Error("Supply the HTTPS website URL from the deployment output.");
  }
  endpoint.pathname = "/api/telegram";

  async function telegram<T>(method: string, data: object = {}): Promise<T> {
    const options = {
      dispatcher,
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
      signal: AbortSignal.timeout(15000),
      redirect: "error" as const,
    };
    // These methods read settings or set the same configuration on each attempt.
    // Keep one deadline and never expose the token-bearing URL or raw errors.
    let response: Response | undefined;
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        response = await fetch(`https://api.telegram.org/bot${token}/${method}`, options);
        break;
      } catch {
        if (options.signal.aborted || attempt === 3) break;
        await new Promise((resolve) => setTimeout(resolve, 250 * attempt));
      }
    }
    if (!response) throw new Error(`Telegram ${method} failed: network error or timeout.`);
    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined);
      throw new Error(`Telegram ${method} failed: HTTP ${response.status}.`);
    }
    const body = await response.json<{ ok: boolean; result: T }>().catch(() => null);
    if (!body?.ok) throw new Error(`Telegram ${method} failed: invalid API response.`);
    return body.result;
  }

  const bot = await telegram<{ username: string }>("getMe");
  if (bot.username.toLowerCase() !== username.toLowerCase()) {
    throw new Error("The bot token and username do not match.");
  }
  const webhook = () => telegram<{ url: string; allowed_updates?: string[] }>("getWebhookInfo");
  const existing = await webhook();
  if (!webhookSecret && existing.url && existing.url !== endpoint.href) {
    throw new Error(
      "This bot already uses another webhook. Use a separate bot for this deployment.",
    );
  }
  if (webhookSecret) {
    const registered = await telegram<boolean>("setWebhook", {
      url: endpoint.href,
      secret_token: webhookSecret,
      allowed_updates: allowedUpdates,
    });
    const confirmed = await webhook();
    if (
      registered !== true ||
      confirmed.url !== endpoint.href ||
      !hasAllowedUpdates(confirmed.allowed_updates)
    ) {
      throw new Error("Telegram did not confirm the webhook.");
    }
  } else if (!existing.url || !hasAllowedUpdates(existing.allowed_updates)) {
    // Omitting secret_token in setWebhook clears Telegram's stored secret.
    // Deployments never call setWebhook, so explicit setup must update the webhook.
    return "Awaiting webhook setup";
  }

  async function menuMatches() {
    const current = await telegram<TelegramMenu["commands"]>("getMyCommands", privateChats);
    return (
      current.length === commands.length &&
      commands.every(
        ({ command, description }, i) =>
          command === current[i].command && description === current[i].description,
      )
    );
  }
  if (await menuMatches()) return "Commands already in sync";
  const updated = await telegram<boolean>("setMyCommands", { ...privateChats, commands });
  if (updated !== true || !(await menuMatches())) {
    throw new Error("Telegram did not confirm the private chat command menu.");
  }
  return "Updated private chat commands";
}
