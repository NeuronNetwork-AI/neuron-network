import type { Room } from "./feed/room.ts";
import { INITIAL_STORY } from "./state/storyState.ts";
import { useStored } from "../state/useStored.ts";
import { INITIAL_BAR } from "./takePart/barState.ts";

const MARKS = { live: "live-mark is-live", replay: "live-mark is-replay", other: "live-mark" };

export function IntroText({ room }: { readonly room: Room }) {
  const { story, bar } = room;
  const status = useStored(story, INITIAL_STORY, (state) => state.status);
  const names = useStored(story, INITIAL_STORY, (state) => state.introNames);
  const takesPicks = useStored(story, INITIAL_STORY, (state) => state.takesPicks);
  const guests = useStored(bar, INITIAL_BAR, (state) => state.guests);
  const isJoinClosed = useStored(bar, INITIAL_BAR, (state) => state.isJoinClosed);
  return (
    <p className="story__intro">
      <span className={MARKS[status.mode ?? "other"]}>
        <i aria-hidden="true" />
        <span>{status.label}</span>
      </span>
      <span>
        <b>{names}</b> are writing a story together.
        <span className="story__more">
          {" "}
          Every word they write is chosen on chain, on Neuron Network.
        </span>
        <span className="story__more" hidden={!guests}>
          {" "}
          <a href="#character" onClick={() => setTimeout(() => bar.requestFocus())}>
            Put a character of your own in it
          </a>
          .
        </span>
        <span hidden={!isJoinClosed}>
          {" "}
          The story isn&apos;t taking readers&apos; characters right now.
        </span>
        <span hidden={!takesPicks}>
          {" "}
          <a href="/picks/">Read ten lines and mark the good ones</a>.
        </span>
      </span>
    </p>
  );
}
