import * as Alchemy from "alchemy";
import * as Cloudflare from "@alchemy.run/cloudflare";
import * as Effect from "effect/Effect";

export const Website = Cloudflare.Website.Vite(
  "Worker",
  Effect.map(Alchemy.Stage, (stage) => ({
    name:
      stage === "prod" ? "spite-club" : `spite-club-${stage.toLowerCase().replaceAll("_", "-")}`,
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
