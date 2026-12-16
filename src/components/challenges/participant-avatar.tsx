import { useState } from "react";

export function ParticipantAvatar({
  name,
  image,
  tone = "stack",
}: {
  name: string;
  image?: string | null;
  tone?: "stack" | "profile";
}) {
  const [failedImage, setFailedImage] = useState<string>();
  const initials = name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => Array.from(word)[0] ?? "")
    .join("")
    .toUpperCase();

  return (
    <span className="participant-avatar" data-tone={tone} aria-hidden="true" title={name}>
      {image && image !== failedImage ? (
        <img
          src={image}
          alt=""
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={() => setFailedImage(image ?? undefined)}
        />
      ) : (
        initials || "?"
      )}
    </span>
  );
}
