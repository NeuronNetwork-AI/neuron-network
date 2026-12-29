import { useStored } from "../state/useStored.ts";
import type { Room } from "./feed/room.ts";
import { INITIAL_STORY } from "./state/storyState.ts";
import { INITIAL_BAR } from "./takePart/barState.ts";

const MARKS = { live: "live-mark is-live", replay: "live-mark is-replay", other: "live-mark" };

export function StoryIntro({ room }: { readonly room: Room }) {
  const status = useStored(room.story, INITIAL_STORY, (state) => state.status);
  const isJoinClosed = useStored(room.bar, INITIAL_BAR, (state) => state.isJoinClosed);
  return (
    <div className="side__top">
      <h1>The live story</h1>
      <p className={MARKS[status.mode ?? "other"]}>
        <i aria-hidden="true" />
        <span>{status.label}</span>
      </p>
      <p className="story__intro">
        Every word is chosen on chain.
        <span hidden={!isJoinClosed}>
          {" "}
          The story isn&apos;t taking readers&apos; characters right now.
        </span>
      </p>
    </div>
  );
}
