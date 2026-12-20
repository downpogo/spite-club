import * as Alchemy from "alchemy";
import * as Cloudflare from "@alchemy.run/cloudflare";
import * as Config from "effect/Config";
import * as Effect from "effect/Effect";
import * as Redacted from "effect/Redacted";

const botUsername = Config.String("TELEGRAM_BOT_USERNAME").pipe(Config.withDefault(""));
const linkSecret = Config.Redacted("MESSAGING_LINK_SECRET").pipe(
  Config.withDefault(Redacted.make("")),
);

function workerName(base: string, stage: string) {
  return stage === "prod" ? base : `${base}-${stage.toLowerCase().replaceAll("_", "-")}`;
}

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
    name: workerName("spite-club", stage),
    dev: { port: 1337, strictPort: true },
    env: {
      DB: Database,
      ATTACHMENTS: Attachments,
      BETTER_AUTH_URL: Cloudflare.Worker.URL,
      BETTER_AUTH_SECRET: Config.Redacted("BETTER_AUTH_SECRET"),
      GOOGLE_CLIENT_ID: Config.NonEmptyString("GOOGLE_CLIENT_ID"),
      GOOGLE_CLIENT_SECRET: Config.Redacted("GOOGLE_CLIENT_SECRET"),
      TELEGRAM_BOT_USERNAME: botUsername,
      MESSAGING_LINK_SECRET: linkSecret,
    },
  })),
);

export const Messaging = Cloudflare.Worker(
  "Messaging",
  Effect.map(Alchemy.Stage, (stage) => ({
    name: workerName("spite-club-messaging", stage),
    main: "./src/messaging/worker.ts",
    dev: { port: 1338, strictPort: true },
    env: {
      DB: Database,
      MESSAGING_LINK_SECRET: linkSecret,
      TELEGRAM_BOT_TOKEN: Config.Redacted("TELEGRAM_BOT_TOKEN"),
      TELEGRAM_WEBHOOK_SECRET: Config.Redacted("TELEGRAM_WEBHOOK_SECRET"),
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
    if (
      Redacted.value(yield* linkSecret).length < 32 ||
      Redacted.value(yield* Config.Redacted("TELEGRAM_WEBHOOK_SECRET")).length < 32 ||
      !Redacted.value(yield* Config.Redacted("TELEGRAM_BOT_TOKEN"))
    ) {
      return yield* Effect.die(new Error("Configure the Telegram bot and linking secrets first."));
    }
    const messaging = yield* Messaging;
    return { url: website.url, messagingUrl: messaging.url };
  }),
);
