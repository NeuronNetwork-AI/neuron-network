import { SEED_LINES } from "./seedLines.ts";
import type { StoryLine } from "./storyState.ts";

function classOf({ tone, isNew, isWriting }: StoryLine): string {
  return ["ln", tone, isNew ? "is-new" : "", isWriting ? "is-writing" : ""]
    .filter(Boolean)
    .join(" ");
}

const nameLook = (tone: string) => (tone === "is-story" ? "sr-only" : undefined);

export function LiveLines({ lines }: { readonly lines: readonly StoryLine[] | null }) {
  return (
    <ol className="lines">
      {lines
        ? lines.map((line) => (
            <li key={line.key} className={classOf(line)}>
              <b className={nameLook(line.tone)}>{line.name}</b>
              <span>{line.text}</span>
            </li>
          ))
        : SEED_LINES.map(({ tone, name, text }) => (
            <li key={text} className={`ln ${tone}`}>
              <b className={nameLook(tone)}>{name}</b>
              <span>{text}</span>
            </li>
          ))}
    </ol>
  );
}
