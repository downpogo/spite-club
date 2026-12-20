import { randomBytes } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";

const url = process.argv[2];
const token = process.env.TELEGRAM_BOT_TOKEN;
const username = process.env.TELEGRAM_BOT_USERNAME;

async function telegram(method, data) {
  const response = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  }).catch(() => null);
  if (!response?.ok)
    throw new Error(`Telegram ${method} failed. Check your bot settings and network.`);
  return (await response.json()).result;
}

if (!url) {
  let file = readFileSync(".env", "utf8");
  const missing = ["MESSAGING_LINK_SECRET", "TELEGRAM_WEBHOOK_SECRET"].filter(
    (key) => !process.env[key],
  );
  for (const key of missing) {
    const line = `${key}=${randomBytes(32).toString("hex")}`;
    const empty = new RegExp(`^${key}=[ \\t]*$`, "m");
    if (empty.test(file)) {
      file = file.replace(empty, line);
    } else {
      file += `\n${line}\n`;
    }
  }
  if (missing.length) {
    writeFileSync(".env", file);
  }
  console.log("Local linking secrets are ready. Existing secrets are unchanged.");
  if (!token || !username)
    console.log("Set TELEGRAM_BOT_USERNAME and TELEGRAM_BOT_TOKEN before deploying.");
} else {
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
  const secret = process.env.TELEGRAM_WEBHOOK_SECRET;
  if (!token || !username || !secret || secret.length < 32)
    throw new Error("Complete Telegram setup before registering a webhook.");
  const bot = await telegram("getMe", {});
  if (bot.username.toLowerCase() !== username.toLowerCase())
    throw new Error("The bot token and username do not match.");
  endpoint.pathname = "/api/telegram";
  const existing = await telegram("getWebhookInfo", {});
  if (existing.url && existing.url !== endpoint.href) {
    throw new Error(
      "This bot already uses another webhook. Use a separate bot for this deployment.",
    );
  }
  await telegram("setWebhook", {
    url: endpoint.href,
    secret_token: secret,
    allowed_updates: ["message"],
  });
  const info = await telegram("getWebhookInfo", {});
  if (info.url !== endpoint.href) throw new Error("Telegram did not confirm the webhook.");
  console.log(`Registered @${bot.username} at ${endpoint.href}.`);
}
