import { useMutation } from "@tanstack/react-query";
import sprinter from "@/assets/club-sprinter.svg";
import google from "@/assets/google.svg";
import { Button } from "@/components/ui/button";
import { authClient } from "@/lib/auth-client";

export function SignIn({ failed }: { failed: boolean }) {
  const signIn = useMutation({
    networkMode: "always",
    mutationFn: () =>
      authClient.signIn.social({
        provider: "google",
        callbackURL: "/",
        errorCallbackURL: "/",
        fetchOptions: { throw: true },
      }),
  });

  return (
    <main className="sign-in">
      <div className="sign-in-content">
        <ClubTitle />
        <p className="mt-[5.4%] text-[clamp(16px,2.3vw,20px)] font-semibold">
          Good habits. Petty reasons.
        </p>
        <Button
          type="button"
          className="google-sign-in"
          disabled={signIn.isPending}
          onClick={() => signIn.mutate()}
        >
          <img src={google} alt="" width={22} height={22} />
          {signIn.isPending ? "Redirecting…" : "Sign in with Google"}
        </Button>
        {(signIn.isError || (signIn.isIdle && failed)) && (
          <p role="alert" className="mt-4 text-sm font-medium">
            Google sign-in didn’t finish. Please try again.
          </p>
        )}
      </div>
    </main>
  );
}

function ClubTitle() {
  return (
    <header>
      <div aria-hidden="true" className="relative mb-[0.2%] -rotate-4">
        <img src={sprinter} alt="" width={492} height={328} className="sprinter mx-auto w-[57%]" />
        <Star className="top-[49%] left-[9%] w-[9.8%] rotate-[7deg] text-[#ffce32]" />
        <Star className="top-[37%] left-[18%] w-[4.6%] -rotate-[10deg] text-(--comic-ink) dark:invert-95" />
        <Star className="top-[57%] right-[5%] w-[7.4%] -rotate-[12deg] text-[#ffce32]" />
        <svg
          viewBox="0 0 66 62"
          className="absolute top-[4%] right-[12%] w-[8.3%] -scale-x-100 -rotate-4 fill-(--comic-ink) dark:invert-95"
        >
          <path d="M59 33L43 7Q39 -1 48 1L56 3Q59 4 60 9L63 32Q63 38 59 33ZM48 43L9 21Q5 18 9 14L19 8Q21 6 26 11L50 39Q55 46 48 43ZM41 55L5 48Q0 47 1 52L3 60Q4 62 8 62L41 59Q48 57 41 55Z" />
        </svg>
      </div>
      <h1 className="club-title">Spite Club</h1>
    </header>
  );
}

function Star({ className }: { className: string }) {
  return (
    <svg viewBox="0 0 64 64" className={`absolute fill-current stroke-(--comic-ink) ${className}`}>
      <path
        d="M32 3Q34 28 60 31Q37 34 33 61Q29 36 4 33Q27 29 32 3Z"
        strokeLinejoin="round"
        strokeWidth="4.5"
      />
    </svg>
  );
}
