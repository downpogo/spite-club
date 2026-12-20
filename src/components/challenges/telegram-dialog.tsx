import { X } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import telegramLogo from "@/assets/telegram.svg";
import { ClubButton } from "@/components/ui/club-button";
import { leave } from "@/components/ui/motion";
import {
  disconnectTelegram,
  startTelegramLink,
  verifyTelegramLink,
} from "@/lib/messaging.functions";
import type { MessagingLink } from "@/messaging/links";

type Props = {
  link: MessagingLink | null;
  onChange: (link: MessagingLink | null) => void;
  onClose: () => void;
};

const titles = {
  start: "Link Telegram",
  verify: "Enter code",
  expired: "Code expired",
  linked: "Telegram linked",
  disconnect: "Disconnect?",
};

export function TelegramDialog({ link, onChange, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [request, setRequest] = useState<Awaited<ReturnType<typeof startTelegramLink>>>(null);
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [step, setStep] = useState<keyof typeof titles>(link ? "linked" : "start");
  const account = link?.displayName ?? "your Telegram account";

  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);

  useEffect(() => {
    if (step !== "verify" || !request) return;
    input.current?.focus();
    const timeout = window.setTimeout(() => {
      setError("");
      setCode("");
      setStep("expired");
    }, request.expiresAt - Date.now());
    return () => window.clearTimeout(timeout);
  }, [step, request]);

  function dismiss() {
    if (dialog.current && !busy) void leave(dialog.current, onClose);
  }

  function back() {
    setError("");
    setCode("");
    setStep(link ? "linked" : "start");
  }

  async function openBot() {
    // Open while the click still has browser permission, before the server round trip.
    const tab = window.open("about:blank", "_blank");
    if (tab) tab.opener = null;
    try {
      const next = request && request.expiresAt > Date.now() ? request : await startTelegramLink();
      if (!next) {
        tab?.close();
        setError("Check the account menu or wait 10 seconds and try again.");
        return;
      }
      setRequest(next);
      if (!tab || tab.closed) {
        setError("Allow pop-ups for Spite Club, then open Telegram again.");
        return;
      }
      tab.location.replace(next.url);
      setCode("");
      setStep("verify");
    } catch {
      tab?.close();
      setError("Couldn’t open Telegram. Please try again.");
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    if (step === "linked") return dismiss();
    setBusy(true);
    setError("");
    try {
      if (step === "start" || step === "expired") {
        await openBot();
      } else if (step === "disconnect" && link) {
        const removed = await disconnectTelegram({ data: { linkId: link.id } });
        if (removed) onChange(null);
        if (dialog.current) await leave(dialog.current, onClose);
      } else if (step === "verify" && request) {
        const result = await verifyTelegramLink({ data: { requestId: request.id, code } });
        setCode("");
        switch (result.status) {
          case "linked":
            onChange(result.link);
            setRequest(null);
            setStep("linked");
            break;
          case "waiting":
            setError("Tap Start in the Spite Club bot to get your code.");
            break;
          case "incorrect":
            setError("That code didn’t match. Check the numbers in Telegram and try again.");
            break;
          case "conflict":
            setError("This account is already linked. Disconnect it before linking again.");
            setRequest(null);
            setStep("start");
            break;
          case "expired":
            setRequest(null);
            setStep("expired");
            break;
        }
      }
    } catch {
      setError("Couldn’t update your connection. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  const primary = {
    start: "Open Telegram",
    verify: "Connect",
    expired: "Get a new code",
    linked: "Done",
    disconnect: "Disconnect",
  };

  return (
    <dialog
      className="challenge-dialog telegram-dialog"
      aria-labelledby="telegram-title"
      ref={dialog}
      onCancel={(event) => {
        event.preventDefault();
        dismiss();
      }}
    >
      <div className="challenge-dialog-scroll">
        <form className="challenge-form telegram-form" onSubmit={(event) => void submit(event)}>
          <div className="telegram-heading">
            <img src={telegramLogo} alt="" />
            <h1 id="telegram-title" aria-live="polite">
              {titles[step]}
            </h1>
            <button
              className="dialog-close"
              disabled={busy}
              type="button"
              onClick={dismiss}
              aria-label="Close dialog"
            >
              <X aria-hidden="true" />
            </button>
          </div>
          {step === "start" && (
            <>
              <p>
                Open the Spite Club bot and tap <strong>Start</strong>. Come back here to enter your
                6-digit code.
              </p>
              <p className="telegram-hint">
                You can disconnect Telegram at any time. You’ll still sign in with Google.
              </p>
            </>
          )}
          {step === "verify" && (
            <>
              <p>Enter the code from the Spite Club bot. It expires in 5 minutes.</p>
              <label className="club-field">
                Telegram code
                <input
                  ref={input}
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  placeholder="6 digits"
                  required
                  pattern="[0-9]{6}"
                  value={code}
                  readOnly={busy}
                  aria-describedby={error ? "telegram-error" : undefined}
                  onChange={(e) => {
                    setCode(e.target.value.replace(/\D/g, "").slice(0, 6));
                    setError("");
                  }}
                />
              </label>
            </>
          )}
          {step === "expired" && (
            <p>
              Your 5 minutes are up. Open the Spite Club bot again and tap <strong>Start</strong>{" "}
              for a new code.
            </p>
          )}
          {step === "linked" && (
            <>
              <p>
                <strong>{link?.displayName ?? "Your Telegram account"}</strong> is connected to your
                Spite Club account.
              </p>
              <p className="telegram-hint">
                You can manage this connection from your account menu.
              </p>
            </>
          )}
          {step === "disconnect" && (
            <>
              <p>
                Disconnect <strong>{account}</strong> from Spite Club?
              </p>
              <p className="telegram-hint">
                Your Challenges and Check-ins will stay. To reconnect, you’ll need a new code.
              </p>
            </>
          )}
          {error && (
            <p id="telegram-error" role="alert">
              {error}
            </p>
          )}
          <div className="telegram-actions">
            {step === "linked" && (
              <ClubButton tone="secondary" onClick={() => setStep("disconnect")}>
                Disconnect
              </ClubButton>
            )}
            {(step === "verify" || step === "disconnect") && (
              <ClubButton tone="secondary" disabled={busy} onClick={back}>
                {step === "verify" ? "Back" : "Cancel"}
              </ClubButton>
            )}
            <ClubButton type="submit" disabled={busy}>
              {busy ? "Please wait…" : primary[step]}
            </ClubButton>
          </div>
        </form>
      </div>
    </dialog>
  );
}
