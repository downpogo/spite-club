import { randomBytes } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { telegramCommands } from "../src/messaging/telegram-commands.ts";
import { configureTelegram } from "./telegram-config.ts";

const menuOnly = process.argv[2] === "--commands-only";
const url = process.argv[menuOnly ? 3 : 2];
const token = process.env.TELEGRAM_BOT_TOKEN;
const username = process.env.TELEGRAM_BOT_USERNAME;

if (!url && !menuOnly) {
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
  if (!url) throw new Error("Supply the HTTPS website URL from the deployment output.");
  const secret = menuOnly ? undefined : process.env.TELEGRAM_WEBHOOK_SECRET;
  if (!token || !username || (!menuOnly && (!secret || secret.length < 32)))
    throw new Error("Complete Telegram setup before registering a webhook.");
  const result = await configureTelegram(
    { username, url, commands: telegramCommands },
    token,
    secret,
  );
  if (!menuOnly) console.log(`Registered @${username} at ${new URL("/api/telegram", url)}.`);
  console.log(result);
}
