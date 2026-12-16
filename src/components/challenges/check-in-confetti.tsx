import { useEffect, useRef } from "react";

export function CheckInConfetti({ onDone }: { onDone: () => void }) {
  const onDoneRef = useRef(onDone);

  useEffect(() => {
    onDoneRef.current = onDone;
  }, [onDone]);

  useEffect(() => {
    const timer = window.setTimeout(() => onDoneRef.current(), 3400);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    let cancelled = false;
    let animationFrame = 0;
    let reset: (() => void) | undefined;

    void import("canvas-confetti")
      .then(({ default: confetti }) => {
        if (cancelled) return;
        const styles = getComputedStyle(document.documentElement);
        const colors = ["--comic-accent", "--comic-sea", "--club-type-face", "--comic-land"].map(
          (token) => styles.getPropertyValue(token).trim(),
        );
        const shared = { ticks: 140, scalar: 1.1, zIndex: 3, colors };
        const end = Date.now() + 3000;

        void confetti({
          ...shared,
          particleCount: 140,
          spread: 180,
          startVelocity: 45,
          origin: { x: 0.5, y: -0.05 },
        });

        const frame = () => {
          if (cancelled) return;
          void confetti({
            ...shared,
            particleCount: 9,
            angle: 60,
            spread: 55,
            startVelocity: 55,
            origin: { x: 0, y: 0.25 },
          });
          void confetti({
            ...shared,
            particleCount: 9,
            angle: 120,
            spread: 55,
            startVelocity: 55,
            origin: { x: 1, y: 0.25 },
          });
          if (Date.now() < end) {
            animationFrame = requestAnimationFrame(frame);
          }
        };

        frame();
        reset = () => confetti.reset();
      })
      .catch(() => undefined);

    return () => {
      cancelled = true;
      cancelAnimationFrame(animationFrame);
      reset?.();
    };
  }, []);

  return null;
}
