import type { FeedEvent } from "./events.ts";
import type { RecordedEvent } from "./recording.ts";

const LONGEST_GAP_MS = 2500;
const END_PAUSE_MS = 10_000;

export type Player = {
  readonly isPaced: boolean;
  readonly isPlaying: () => boolean;
  readonly wait: (ms: number) => Promise<void>;
  readonly begin: () => void;
  readonly hear: (event: FeedEvent) => void;
  readonly end: () => void;
};

async function playOnce(events: readonly RecordedEvent[], player: Player): Promise<void> {
  let previous: number | null = null;
  for (const { at, event } of events) {
    if (previous !== null && player.isPaced) {
      await player.wait(Math.min(at - previous, LONGEST_GAP_MS));
    }
    if (!player.isPlaying()) return;
    previous = at;
    player.hear(event);
  }
}

export async function playRecording(
  events: readonly RecordedEvent[],
  player: Player,
): Promise<void> {
  do {
    player.begin();
    await playOnce(events, player);
    if (!player.isPaced || !player.isPlaying()) return;
    player.end();
    await player.wait(END_PAUSE_MS);
  } while (player.isPlaying());
}
