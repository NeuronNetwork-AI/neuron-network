import { useState } from "react";
import { useStored } from "../state/useStored.ts";
import { CastPanel } from "./cast/CastPanel.tsx";
import { DetailsSwitch } from "./DetailsSwitch.tsx";
import type { Room } from "./feed/room.ts";
import { INITIAL_STORY } from "./state/storyState.ts";
import { StoryIntro } from "./StoryIntro.tsx";
import { INITIAL_BAR } from "./takePart/barState.ts";

export function StorySide({ room }: { readonly room: Room }) {
  const [isOpen, setOpen] = useState(false);
  const cast = useStored(room.story, INITIAL_STORY, (state) => state.cast);
  const readers = useStored(room.story, INITIAL_STORY, (state) => state.readers);
  const takesPicks = useStored(room.story, INITIAL_STORY, (state) => state.takesPicks);
  const me = useStored(room.bar, INITIAL_BAR, (state) => state.me?.address ?? null);
  return (
    <div className={isOpen ? "side is-open" : "side"}>
      <StoryIntro room={room} />
      <CastPanel cast={cast} readers={readers} me={me} />
      <div className="side__tools">
        <button
          type="button"
          className="side__more"
          aria-expanded={isOpen}
          onClick={() => setOpen(!isOpen)}
        >
          {isOpen ? "Back to the story" : "Meet the cast"}
        </button>
        <DetailsSwitch follower={room.follower} />
        <p className="side__links">
          <a href="/picks/" hidden={!takesPicks}>
            Mark the best lines
          </a>
          <a href="/explorer/?network=live">Explorer</a>
        </p>
      </div>
    </div>
  );
}
