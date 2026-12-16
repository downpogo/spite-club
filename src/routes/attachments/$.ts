import { createFileRoute } from "@tanstack/react-router";
import { env } from "cloudflare:workers";
import { and, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { checkIn, participant } from "@/db/schema";
import { getAuth } from "@/lib/auth.server";

const attachmentKeyPattern = /^challenge\/[a-z0-9-]+\/([a-z0-9-]+)\.(jpg|png|webp)$/i;
const contentTypes = {
  jpg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
} as const;

export const Route = createFileRoute("/attachments/$")({
  server: {
    handlers: {
      GET: async ({ request, params }) => {
        const session = await getAuth().api.getSession({ headers: request.headers });
        if (!session) {
          return new Response("Sign in required", { status: 401 });
        }

        const key = params._splat ?? "";
        const match = attachmentKeyPattern.exec(key);
        if (!match) {
          return new Response("Attachment not found", { status: 404 });
        }

        // This slice exposes each Check-in Attachment only to its owner.
        const [owned] = await drizzle(env.DB)
          .select({ key: checkIn.attachmentKey })
          .from(checkIn)
          .innerJoin(participant, eq(participant.id, checkIn.participantId))
          .where(
            and(
              eq(checkIn.id, match[1]),
              eq(checkIn.attachmentKey, key),
              eq(participant.userId, session.user.id),
            ),
          )
          .limit(1);
        if (!owned) {
          return new Response("Attachment not found", { status: 404 });
        }

        const object = await env.ATTACHMENTS.get(key);
        if (!object) {
          return new Response("Attachment not found", { status: 404 });
        }

        return new Response(object.body, {
          headers: {
            "Content-Type": contentTypes[match[2].toLowerCase() as keyof typeof contentTypes],
            "Content-Length": String(object.size),
            "Cache-Control": "private, max-age=3600",
            ETag: object.httpEtag,
            Vary: "Cookie",
            "X-Content-Type-Options": "nosniff",
          },
        });
      },
    },
  },
});
