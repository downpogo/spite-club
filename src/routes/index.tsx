import { createFileRoute } from "@tanstack/react-router";
import { createServerFn } from "@tanstack/react-start";
import { getRequestHeaders } from "@tanstack/react-start/server";
import { SignIn } from "@/components/sign-in";
import { getAuth } from "@/lib/auth.server";

const isSignedIn = createServerFn({ method: "GET" }).handler(async () => {
  const session = await getAuth().api.getSession({ headers: getRequestHeaders() });
  return Boolean(session);
});

export const Route = createFileRoute("/")({
  loader: () => isSignedIn(),
  headers: () => ({ "Cache-Control": "private, no-store" }),
  validateSearch: (search) => ({
    error: typeof search.error === "string" ? search.error : undefined,
  }),
  component: Home,
});

function Home() {
  const signedIn = Route.useLoaderData();
  const { error } = Route.useSearch();

  return signedIn ? null : <SignIn failed={Boolean(error)} />;
}
