import { createFileRoute, redirect } from "@tanstack/react-router";
import { createServerFn } from "@tanstack/react-start";
import { getRequestHeaders } from "@tanstack/react-start/server";
import { SignIn } from "@/components/sign-in";
import { getAuth } from "@/lib/auth.server";

const isSignedIn = createServerFn({ method: "GET" }).handler(async () => {
  const session = await getAuth().api.getSession({ headers: getRequestHeaders() });
  return Boolean(session);
});

export const Route = createFileRoute("/")({
  loader: async () => {
    if (await isSignedIn()) {
      throw redirect({ to: "/challenges", replace: true });
    }
  },
  headers: () => ({ "Cache-Control": "private, no-store" }),
  validateSearch: (search) => ({
    error: typeof search.error === "string" ? search.error : undefined,
  }),
  component: Home,
});

function Home() {
  const { error } = Route.useSearch();

  return <SignIn failed={Boolean(error)} />;
}
