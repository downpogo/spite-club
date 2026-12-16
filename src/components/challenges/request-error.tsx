import { ClubButton } from "@/components/ui/club-button";

export function RequestError({
  message,
  isRetrying,
  onRetry,
}: {
  message: string;
  isRetrying: boolean;
  onRetry: () => void;
}) {
  return (
    <div className="request-error" role="alert">
      <p>{message}</p>
      <ClubButton tone="secondary" onClick={onRetry} disabled={isRetrying}>
        {isRetrying ? "Retrying…" : "Try again"}
      </ClubButton>
    </div>
  );
}
