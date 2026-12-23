import type { Desk } from "../../desk/Desk.ts";
import { formatted } from "../../words.ts";
import { usePart } from "../useDesk.ts";

const BLOCKS = 16;
const NEWEST = BLOCKS - 1;
const OLDEST_RECENT = 11;

function lookOf(index: number): string | undefined {
  if (index === NEWEST) return "is-new";
  return index > OLDEST_RECENT ? "is-recent" : undefined;
}

const PLACES = Array.from({ length: BLOCKS }, (_, index) => index);

export function BlocksCard({ desk }: { readonly desk: Desk }) {
  const block = usePart(desk, (state) => state.story.block);
  return (
    <a className="card" href="/explorer/">
      <span className="card__show card__blocks" aria-hidden="true">
        {PLACES.map((place) => (
          <i key={place} className={lookOf(place)} />
        ))}
      </span>
      <span className="card__foot">
        <span className="card__name">Explorer</span>
        <span>{block === null ? "every block" : `block ${formatted(block)}`}</span>
      </span>
    </a>
  );
}
