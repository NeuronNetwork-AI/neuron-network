import { LLM_DEVNET_STORY } from "../programs/labels.ts";
import type { StoryText } from "../story/storyText.ts";

const SHOWN = 220;

function clipped(text: string): string {
  if (text.length <= SHOWN) return text;
  return `${text.slice(0, SHOWN).replace(/\s+\S*$/, "")}…`;
}

export function Opening({ opening }: { readonly opening: StoryText }) {
  return (
    <blockquote className="ex-quote">
      <p>
        {opening.prompt && <span className="muted">{opening.prompt}</span>}
        {clipped(opening.text)}
      </p>
      <footer>
        How the first story begins. The prompt is in grey.{" "}
        <a href={`#/address/${LLM_DEVNET_STORY}`}>Read all of it</a>
      </footer>
    </blockquote>
  );
}
