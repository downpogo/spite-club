import type { InferEnv } from "@alchemy.run/cloudflare";
import type { Website } from "../alchemy.run";

declare global {
  namespace Cloudflare {
    interface Env extends InferEnv<typeof Website> {}
  }
}
