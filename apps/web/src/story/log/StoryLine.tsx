import type { LineEntry } from "../state/logEntries.ts";
import { LineMetaText } from "./LineMetaText.tsx";
import { WorkText } from "./WorkText.tsx";

function classOf({ isStory, voice, isNew, phase }: LineEntry): string {
  const names = [
    "l",
    isStory ? "l--story c-dim" : `c-${voice}`,
    isNew && "is-new",
    phase === "passed" && "l--pass",
  ];
  return names.filter(Boolean).join(" ");
}

export function StoryLine({ line }: { readonly line: LineEntry }) {
  return (
    <p className={classOf(line)}>
      <span className={line.isStory ? "l__who sr-only" : "l__who"} title={line.title ?? undefined}>
        {line.name}
      </span>
      <span className={line.phase === "writing" ? "l__body thinking" : "l__body"}>{line.body}</span>
      {line.work && <WorkText work={line.work} />}
      {line.meta && <LineMetaText meta={line.meta} />}
    </p>
  );
}
