import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/")({ component: Home });

function Home() {
  return (
    <main className="grid min-h-dvh place-items-center">
      <h1 className="text-4xl">Spite Club</h1>
    </main>
  );
}
