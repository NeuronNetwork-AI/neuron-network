import { SEED_LINES } from "./seedLines.ts";
import type { StoryLine } from "./storyState.ts";

function classOf({ tone, isNew, isWriting }: StoryLine): string {
  return ["ln", tone, isNew ? "is-new" : "", isWriting ? "is-writing" : ""]
    .filter(Boolean)
    .join(" ");
}

export function LiveLines({ lines }: { readonly lines: readonly StoryLine[] | null }) {
  return (
    <ol className="lines">
      {lines
        ? lines.map((line) => (
            <li key={line.key} className={classOf(line)}>
              <b>{line.name}</b>
              <span>{line.text}</span>
            </li>
          ))
        : SEED_LINES.map(({ tone, name, text }) => (
            <li key={text} className={`ln ${tone}`}>
              <b>{name}</b>
              <span>{text}</span>
            </li>
          ))}
    </ol>
  );
}
