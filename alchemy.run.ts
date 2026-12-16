import * as Alchemy from "alchemy";
import * as Cloudflare from "@alchemy.run/cloudflare";
import * as Config from "effect/Config";
import * as Effect from "effect/Effect";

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
    dev: { port: 1337, strictPort: true },
    env: {
      DB: Database,
      ATTACHMENTS: Attachments,
      BETTER_AUTH_URL: Cloudflare.Worker.URL,
      BETTER_AUTH_SECRET: Config.Redacted("BETTER_AUTH_SECRET"),
      GOOGLE_CLIENT_ID: Config.NonEmptyString("GOOGLE_CLIENT_ID"),
      GOOGLE_CLIENT_SECRET: Config.Redacted("GOOGLE_CLIENT_SECRET"),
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
    return { url: website.url };
  }),
);
