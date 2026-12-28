import type { CastMember, Reader } from "../state/storyState.ts";
import { CastCard } from "./CastCard.tsx";
import { CastSkeleton } from "./CastSkeleton.tsx";
import { ReaderCards } from "./ReaderCards.tsx";
import { useCastBox } from "./useCastBox.ts";

type CastPanelProps = {
  readonly cast: readonly CastMember[] | null;
  readonly readers: readonly Reader[];
  readonly me: string | null;
};

export function CastPanel({ cast, readers, me }: CastPanelProps) {
  const { box, members, guests, hasMore, measure } = useCastBox(cast, readers, me);
  return (
    <aside
      className={hasMore ? "cast has-more" : "cast"}
      aria-label="Characters"
      ref={box}
      onScroll={measure}
    >
      <div className="cast__list" ref={members}>
        {cast ? (
          cast.map((member) => <CastCard key={member.id} member={member} />)
        ) : (
          <CastSkeleton />
        )}
      </div>
      <ReaderCards readers={readers} me={me} playing={guests} />
      <details className="cast__fold">
        <summary>How the cast works</summary>
        <p className="cast__note">
          Every few turns, topics a character keeps bringing up become their likes, and no two
          characters share one. Each new chapter tells the model what everyone has come to like.
        </p>
        <p className="cast__note" hidden={readers.length === 0}>
          Once a reader&apos;s character joins, it stays in the story. Up to three of them appear in
          each chapter, and they take turns when there are more.
        </p>
      </details>
    </aside>
  );
}
