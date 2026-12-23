import type { Desk } from "../../desk/Desk.ts";
import { usePart } from "../useDesk.ts";
import type { StoryLine } from "../storyNews.ts";

const CAST_COLORS: ReadonlyMap<string, string> = new Map([
  ["lily", "var(--cast-lily)"],
  ["ben", "var(--cast-ben)"],
  ["max", "var(--cast-max)"],
  ["narrator", "var(--cast-story)"],
]);

function Line({ line }: { readonly line: StoryLine }) {
  const color = CAST_COLORS.get(line.who) ?? "var(--color-text-secondary)";
  return (
    <span>
      <b style={{ color }}>{line.name}</b> {line.line}
    </span>
  );
}

export function StoryCard({ desk }: { readonly desk: Desk }) {
  const lines = usePart(desk, (state) => state.story.lines);
  return (
    <a className="card" href="/story/">
      <span className="card__show card__story">
        {lines.length === 0 ? (
          <span className="card__faint">
            The live story, written by the model one line at a time.
          </span>
        ) : (
          <>
            {lines.map((line) => (
              <Line key={line.number} line={line} />
            ))}
            <span className="card__faint">writing the next line…</span>
          </>
        )}
      </span>
      <span className="card__foot">
        <span className="card__name">Live story</span>
        <span>updates live</span>
      </span>
    </a>
  );
}
