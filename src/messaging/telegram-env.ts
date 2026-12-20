export type TelegramEnv = Pick<
  Cloudflare.Env,
  | "DB"
  | "ATTACHMENTS"
  | "BETTER_AUTH_URL"
  | "TELEGRAM_BOT_USERNAME"
  | "TELEGRAM_BOT_TOKEN"
  | "TELEGRAM_WEBHOOK_SECRET"
  | "MESSAGING_LINK_SECRET"
>;
