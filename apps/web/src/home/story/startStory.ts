import type { OpenFeed } from "../environment.ts";
import type { Signals } from "../signals.ts";
import { applyEvent } from "./applyEvent.ts";
import type { Told } from "./applyEvent.ts";
import { showCharacters } from "./characters.ts";
import { parseFeedEvent } from "./feedEvent.ts";
import { followFeed } from "./feedLink.ts";
import type { FeedListener } from "./feedLink.ts";
import type { ValueStore } from "../../state/ValueStore.ts";
import type { StoryState } from "./storyState.ts";

const SETTLE_MS = 1_500;

type StoryParts = {
  readonly address: string;
  readonly open: OpenFeed;
  readonly store: ValueStore<StoryState>;
  readonly signals: Signals;
  readonly isStill: boolean;
};

function passOn({ state, band, fired }: Told, { store, signals }: StoryParts): void {
  store.set(state);
  if (band) signals.addBandLine(band);
  if (fired) signals.fire(fired.word);
}

export function startStory(parts: StoryParts): () => void {
  const { store, isStill } = parts;
  let isSettled = false;
  let settling: ReturnType<typeof setTimeout> | undefined;

  const listener: FeedListener = {
    message: (data) => {
      const event = parseFeedEvent(data);
      if (!event) return false;
      settling ??= setTimeout(() => (isSettled = true), SETTLE_MS);
      if (event.type === "hello") showCharacters(event.takesCharacters, true);
      passOn(applyEvent(store.state(), event, { isSettled, isStill }), parts);
      return true;
    },
    opened: () => {
      const state = store.state();
      if (state.isStarted) store.set({ ...state, pill: "live" });
    },
    lost: () => store.set({ ...store.state(), pill: "reconnecting" }),
    silent: () => showCharacters(false, false),
  };

  const stop = followFeed({ address: parts.address, open: parts.open, listener });
  return () => {
    clearTimeout(settling);
    stop();
  };
}
