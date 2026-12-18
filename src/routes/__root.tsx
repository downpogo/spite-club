import type { QueryClient } from "@tanstack/react-query";
import { createRootRouteWithContext, HeadContent, Scripts } from "@tanstack/react-router";
import { createServerFn } from "@tanstack/react-start";
import { getRequestUrl } from "@tanstack/react-start/server";
import bangersFont from "@fontsource/bangers/files/bangers-latin-400-normal.woff2?url";
import favicon from "@/assets/favicon.svg?url";
import socialImage from "@/assets/og-image.png?url";
import type { ReactNode } from "react";
import { CheckInConfettiProvider } from "@/components/challenges/check-in-confetti";
import { ToastProvider } from "@/components/ui/toast";
import styles from "../styles.css?url";

const siteName = "Spite Club";
const siteDescription = "The accountability app";
const socialImageAlt = `${siteName} — ${siteDescription}`;
const getSiteOrigin = createServerFn({ method: "GET" }).handler(
  () => getRequestUrl({ xForwardedHost: true }).origin,
);

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  loader: () => getSiteOrigin(),
  head: ({ loaderData }) => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1, viewport-fit=cover" },
      { name: "color-scheme", content: "light dark" },
      { title: siteName },
      { name: "description", content: siteDescription },
      { property: "og:site_name", content: siteName },
      { property: "og:title", content: siteName },
      { property: "og:description", content: siteDescription },
      { property: "og:type", content: "website" },
      { property: "og:url", content: loaderData },
      { property: "og:image", content: new URL(socialImage, loaderData).href },
      { property: "og:image:type", content: "image/png" },
      { property: "og:image:width", content: "1200" },
      { property: "og:image:height", content: "630" },
      { property: "og:image:alt", content: socialImageAlt },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "twitter:title", content: siteName },
      { name: "twitter:description", content: siteDescription },
      { name: "twitter:image", content: new URL(socialImage, loaderData).href },
      { name: "twitter:image:alt", content: socialImageAlt },
    ],
    links: [
      { rel: "icon", href: favicon, type: "image/svg+xml", sizes: "any" },
      {
        rel: "preload",
        href: bangersFont,
        as: "font",
        type: "font/woff2",
        crossOrigin: "anonymous",
      },
      { rel: "stylesheet", href: styles },
    ],
  }),
  shellComponent: RootDocument,
});

function RootDocument({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <head>
        <HeadContent />
      </head>
      <body
        onPointerDownCapture={() => {
          document.body.dataset.pointer = "";
        }}
        onKeyDownCapture={() => {
          delete document.body.dataset.pointer;
        }}
      >
        <CheckInConfettiProvider>
          <ToastProvider>{children}</ToastProvider>
        </CheckInConfettiProvider>
        <Scripts />
      </body>
    </html>
  );
}
