import { shownOrder } from "../state/readers.ts";
import type { CastMember, Reader } from "../state/storyState.ts";
import { CastCard } from "./CastCard.tsx";
import { CastSkeleton } from "./CastSkeleton.tsx";
import { ReaderCard } from "./ReaderCard.tsx";
import { useCastBox } from "./useCastBox.ts";

type CastPanelProps = {
  readonly cast: readonly CastMember[] | null;
  readonly readers: readonly Reader[];
  readonly me: string | null;
};

export function CastPanel({ cast, readers, me }: CastPanelProps) {
  const { box, members, guests, hasMore, measure } = useCastBox(cast, readers, me);
  const isEmpty = readers.length === 0;
  return (
    <aside
      className={hasMore ? "cast has-more" : "cast"}
      aria-label="Characters"
      ref={box}
      onScroll={measure}
    >
      <p className="caption">Cast</p>
      <div className="cast__list" ref={members}>
        {cast ? (
          cast.map((member) => <CastCard key={member.id} member={member} />)
        ) : (
          <CastSkeleton />
        )}
      </div>
      <p className="caption" hidden={isEmpty}>
        Readers&apos; characters
      </p>
      <div className="cast__list" hidden={isEmpty} ref={guests}>
        {shownOrder(readers).map((reader) => (
          <ReaderCard key={reader.wallet} reader={reader} isMine={me === reader.wallet} />
        ))}
      </div>
      <p className="cast__note" hidden={isEmpty}>
        A reader&apos;s character stays in the story once it&apos;s in. Up to three play in each
        chapter, and when more are in the story they take turns.
      </p>
      <p className="cast__note">
        Every few turns, topics a character keeps bringing up become their likes, and no two
        characters share one. Each new chapter tells the model what everyone has come to like.
      </p>
    </aside>
  );
}
