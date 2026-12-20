import { createFileRoute } from "@tanstack/react-router";
import { env } from "cloudflare:workers";
import { handleTelegramWebhook } from "@/messaging/telegram.server";

export const Route = createFileRoute("/api/telegram")({
  server: {
    handlers: {
      POST: ({ request }) => handleTelegramWebhook(request, env),
    },
  },
});
