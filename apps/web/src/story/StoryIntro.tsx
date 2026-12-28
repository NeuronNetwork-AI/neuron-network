import type { Room } from "./feed/room.ts";
import { INITIAL_STORY } from "./state/storyState.ts";
import { useStored } from "../state/useStored.ts";
import { INITIAL_BAR } from "./takePart/barState.ts";

const MARKS = { live: "live-mark is-live", replay: "live-mark is-replay", other: "live-mark" };

type StoryIntroProps = {
  readonly room: Room;
  readonly onJoin: () => void;
};

function Invitation({ room, onJoin }: StoryIntroProps) {
  const { story, bar } = room;
  const takesPicks = useStored(story, INITIAL_STORY, (state) => state.takesPicks);
  const guests = useStored(bar, INITIAL_BAR, (state) => state.guests);
  const isJoinClosed = useStored(bar, INITIAL_BAR, (state) => state.isJoinClosed);
  const join = () => {
    onJoin();
    setTimeout(() => bar.requestFocus());
  };
  return (
    <>
      <span hidden={!guests}>
        {" "}
        <a href="#character" onClick={join}>
          Add a character of your own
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
    </>
  );
}

export function StoryIntro({ room, onJoin }: StoryIntroProps) {
  const status = useStored(room.story, INITIAL_STORY, (state) => state.status);
  const names = useStored(room.story, INITIAL_STORY, (state) => state.introNames);
  return (
    <>
      <div className="side__top">
        <h1>The live story</h1>
        <p className={MARKS[status.mode ?? "other"]}>
          <i aria-hidden="true" />
          <span>{status.label}</span>
        </p>
      </div>
      <p className="story__intro">
        <b>{names}</b> are writing a story together. Every word they write is chosen on chain, on
        Neuron Network.
        <Invitation room={room} onJoin={onJoin} />
      </p>
    </>
  );
}
