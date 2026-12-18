import {
  type AnimationEvent,
  createContext,
  type CSSProperties,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";

const CheckInConfettiContext = createContext<(() => void) | null>(null);

export function CheckInConfettiProvider({ children }: { children: ReactNode }) {
  const [confettiKey, setConfettiKey] = useState(0);
  const celebrate = useCallback(() => {
    if (!document.body.hasAttribute("data-pointer")) return;
    setConfettiKey(Date.now());
  }, []);

  return (
    <CheckInConfettiContext.Provider value={celebrate}>
      {children}
      {confettiKey > 0 && <CheckInConfetti key={confettiKey} onDone={() => setConfettiKey(0)} />}
    </CheckInConfettiContext.Provider>
  );
}

export function useCheckInConfetti() {
  const celebrate = useContext(CheckInConfettiContext);
  if (!celebrate) {
    throw new Error("useCheckInConfetti must be used within CheckInConfettiProvider.");
  }
  return celebrate;
}

const CONFETTI_PIECES = [
  { left: "5%", rest: "52vh", spin: "180deg", color: "var(--comic-accent)" },
  { left: "12%", rest: "68vh", spin: "-160deg", color: "var(--comic-sea)" },
  { left: "20%", rest: "45vh", spin: "240deg", color: "var(--club-type-face)" },
  { left: "28%", rest: "76vh", spin: "-220deg", color: "var(--comic-land)" },
  { left: "36%", rest: "60vh", spin: "300deg", color: "var(--comic-accent)" },
  { left: "44%", rest: "40vh", spin: "-140deg", color: "var(--comic-sea)" },
  { left: "52%", rest: "72vh", spin: "260deg", color: "var(--club-type-face)" },
  { left: "60%", rest: "50vh", spin: "-200deg", color: "var(--comic-land)" },
  { left: "68%", rest: "65vh", spin: "320deg", color: "var(--comic-accent)" },
  { left: "76%", rest: "42vh", spin: "-240deg", color: "var(--comic-sea)" },
  { left: "84%", rest: "70vh", spin: "190deg", color: "var(--club-type-face)" },
  { left: "92%", rest: "55vh", spin: "-280deg", color: "var(--comic-land)" },
  { left: "9%", rest: "84vh", spin: "250deg", color: "var(--comic-sea)" },
  { left: "23%", rest: "64vh", spin: "-300deg", color: "var(--comic-accent)" },
  { left: "38%", rest: "80vh", spin: "170deg", color: "var(--comic-land)" },
  { left: "55%", rest: "54vh", spin: "-260deg", color: "var(--comic-sea)" },
  { left: "72%", rest: "82vh", spin: "230deg", color: "var(--club-type-face)" },
  { left: "88%", rest: "66vh", spin: "-190deg", color: "var(--comic-accent)" },
] as const;

type ConfettiPiece = (typeof CONFETTI_PIECES)[number];
type ConfettiPieceStyle = CSSProperties & {
  "--confetti-left": string;
  "--confetti-rest": string;
  "--confetti-drift": string;
  "--confetti-spin": string;
  "--confetti-color": string;
  "--confetti-order": number;
};

function getConfettiPieceStyle(piece: ConfettiPiece, index: number): ConfettiPieceStyle {
  return {
    "--confetti-left": piece.left,
    "--confetti-rest": piece.rest,
    "--confetti-drift": index % 2 === 0 ? "var(--club-gutter)" : "calc(-1 * var(--club-gutter))",
    "--confetti-spin": piece.spin,
    "--confetti-color": piece.color,
    "--confetti-order": index % 6,
  };
}

function CheckInConfetti({ onDone }: { onDone: () => void }) {
  const onDoneRef = useRef(onDone);
  const completedPieces = useRef(0);

  useEffect(() => {
    onDoneRef.current = onDone;
  }, [onDone]);

  function finishPiece(event: AnimationEvent<HTMLSpanElement>) {
    if (
      event.animationName !== "check-in-confetti-fall" &&
      event.animationName !== "check-in-confetti-fade"
    )
      return;
    completedPieces.current += 1;
    if (completedPieces.current === CONFETTI_PIECES.length) onDoneRef.current();
  }

  return (
    <div className="check-in-confetti" aria-hidden="true">
      {CONFETTI_PIECES.map((piece, index) => (
        <span
          key={`${piece.left}-${piece.rest}`}
          className="check-in-confetti-piece"
          style={getConfettiPieceStyle(piece, index)}
          onAnimationEnd={finishPiece}
        />
      ))}
    </div>
  );
}
