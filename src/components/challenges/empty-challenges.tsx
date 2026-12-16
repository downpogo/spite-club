import sprinter from "@/assets/club-sprinter.svg";
import { ClubButton } from "@/components/ui/club-button";

export function EmptyChallenges({ isAdmin, onCreate }: { isAdmin: boolean; onCreate: () => void }) {
  return (
    <section className="empty-challenges">
      <img src={sprinter} alt="" className="empty-challenges-art" />
      <p className="empty-challenges-kicker">THE CLUB IS QUIET</p>
      <h1>NO CHALLENGES. YET.</h1>
      <p className="empty-challenges-copy">
        Start with one shared goal and a slightly unreasonable reason to finish it.
      </p>
      {isAdmin && (
        <ClubButton className="empty-challenges-action" onClick={onCreate}>
          Create the first challenge
        </ClubButton>
      )}
    </section>
  );
}
