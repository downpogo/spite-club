import * as Alchemy from "alchemy";
import * as Cloudflare from "@alchemy.run/cloudflare";
import * as Config from "effect/Config";
import * as Effect from "effect/Effect";
import * as Redacted from "effect/Redacted";
import { configureTelegram, type TelegramMenu } from "./scripts/telegram-config";
import { telegramCommands } from "./src/messaging/telegram-commands";

function optionalSecret(name: string) {
  return Config.Redacted(name).pipe(Config.withDefault(Redacted.make("")));
}

const botUsername = Config.String("TELEGRAM_BOT_USERNAME").pipe(Config.withDefault(""));
const linkSecret = optionalSecret("MESSAGING_LINK_SECRET");
const botToken = optionalSecret("TELEGRAM_BOT_TOKEN");
const webhookSecret = optionalSecret("TELEGRAM_WEBHOOK_SECRET");

const Database = Cloudflare.D1.Database("Database", {
  migrations: "./drizzle",
  primaryLocationHint: "apac",
});

const Attachments = Cloudflare.R2.Bucket("Attachments", {
  locationHint: "apac",
  publicAccess: false,
});

export const Website = Cloudflare.Website.Vite(
  "Worker",
  Effect.map(Alchemy.Stage, (stage) => ({
    name:
      stage === "prod" ? "spite-club" : `spite-club-${stage.toLowerCase().replaceAll("_", "-")}`,
    ...(stage === "prod" && {
      domain: { name: "spite-club.downpogo.com", zoneName: "downpogo.com" },
      workersDev: false,
    }),
    dev: { port: 1337, strictPort: true },
    env: {
      DB: Database,
      ATTACHMENTS: Attachments,
      BETTER_AUTH_URL: Cloudflare.Worker.URL,
      BETTER_AUTH_SECRET: Config.Redacted("BETTER_AUTH_SECRET"),
      GOOGLE_CLIENT_ID: Config.NonEmptyString("GOOGLE_CLIENT_ID"),
      GOOGLE_CLIENT_SECRET: Config.Redacted("GOOGLE_CLIENT_SECRET"),
      TELEGRAM_BOT_USERNAME: botUsername,
      TELEGRAM_BOT_TOKEN: botToken,
      TELEGRAM_WEBHOOK_SECRET: webhookSecret,
      MESSAGING_LINK_SECRET: linkSecret,
    },
  })),
);

export default Alchemy.Stack(
  "Spite Club",
  {
    providers: Cloudflare.providers(),
    state: Cloudflare.state(),
  },
  Effect.gen(function* () {
    const website = yield* Website;
    const username = yield* botUsername;
    if (!username) return { url: website.url };
    if (!/^[a-zA-Z0-9_]{2,29}bot$/i.test(username)) {
      return yield* Effect.die(new Error("Set TELEGRAM_BOT_USERNAME without the @ prefix."));
    }
    const token = yield* botToken;
    if (
      Redacted.value(yield* linkSecret).length < 32 ||
      Redacted.value(yield* webhookSecret).length < 32 ||
      !Redacted.value(token)
    ) {
      return yield* Effect.die(new Error("Configure the Telegram bot and linking secrets first."));
    }
    if (!(yield* Alchemy.ALCHEMY_DEV)) {
      // Alchemy persists action inputs. Only capture the secret in the runner.
      const syncMenu = Alchemy.Action("TelegramCommands", (menu: TelegramMenu) =>
        Effect.tryPromise(() => configureTelegram(menu, Redacted.value(token))),
      );
      yield* syncMenu({ username, url: website.url, commands: telegramCommands });
    }
    return { url: website.url };
  }),
);
