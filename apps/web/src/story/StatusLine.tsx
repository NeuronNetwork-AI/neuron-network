import { GITHUB } from "../chrome/links.ts";
import { INITIAL_STORY } from "./state/storyState.ts";
import type { StoryState } from "./state/storyState.ts";
import { useStored } from "../state/useStored.ts";
import type { ValueStore } from "../state/ValueStore.ts";

export function StatusLine({ story }: { readonly story: ValueStore<StoryState> }) {
  const modelLine = useStored(story, INITIAL_STORY, (state) => state.modelLine);
  const statsLine = useStored(story, INITIAL_STORY, (state) => state.statsLine);
  return (
    <footer className="wrap status">
      <span data-foot-model="">{modelLine}</span>
      <span data-foot-stats="">{statsLine}</span>
      <span className="status__links">
        <a href="/docs/llm.html">How it works</a>
        <a href={GITHUB} rel="me noopener">
          GitHub
        </a>
        <a href="/licenses/NOTICE.txt">Notices</a>
      </span>
    </footer>
  );
}
