export type TelegramMenu = {
  username: string;
  url: string | undefined;
  commands: readonly { command: string; description: string }[];
};

const privateChats = { scope: { type: "all_private_chats" }, language_code: "" };
const allowedUpdates = ["message", "callback_query"];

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
    // Never include the token-bearing request URL or error cause in deployment logs.
    const response = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
      signal: AbortSignal.timeout(15000),
      redirect: "error",
    }).catch(() => null);
    const body = response?.ok
      ? await response.json<{ ok: boolean; result: T }>().catch(() => null)
      : null;
    if (!body?.ok)
      throw new Error(`Telegram ${method} failed. Check your bot settings and network.`);
    return body.result;
  }

  const bot = await telegram<{ username: string }>("getMe");
  if (bot.username.toLowerCase() !== username.toLowerCase()) {
    throw new Error("The bot token and username do not match.");
  }
  const webhook = () => telegram<{ url: string; allowed_updates?: string[] }>("getWebhookInfo");
  const existing = await webhook();
  if (existing.url && existing.url !== endpoint.href) {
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
  } else if (!existing.url) {
    return "Awaiting webhook setup";
  } else if (!hasAllowedUpdates(existing.allowed_updates)) {
    // The URL already matches this site. Add new update types without moving the webhook.
    const updated = await telegram<boolean>("setWebhook", {
      url: endpoint.href,
      allowed_updates: allowedUpdates,
    });
    const confirmed = await webhook();
    if (
      updated !== true ||
      confirmed.url !== endpoint.href ||
      !hasAllowedUpdates(confirmed.allowed_updates)
    ) {
      throw new Error("Telegram did not confirm the webhook updates.");
    }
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
