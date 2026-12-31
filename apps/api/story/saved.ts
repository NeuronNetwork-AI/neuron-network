import fs from "node:fs";
import path from "node:path";
import type { SavedAsks } from "./asks/line.ts";
import type { FeedPlace } from "./feed.ts";
import type { SavedVoice } from "./voices.ts";

const STATE_VERSION = 1;

export type ToldLine = { who: string; name: string; text: string };
export type StoryPlace = FeedPlace & {
  seed: number;
  savedAt: string;
  n: number;
  chapter: number;
  sofar: string | null;
  lastNarration: string | null;
  narrations: number;
  chainNo: number;
  genesis: string;
  session: string | null;
  turnsOnChain: number;
  last: string | null;
  voices: SavedVoice[];
  lines: ToldLine[];
  asks: SavedAsks | undefined;
  picks: unknown;
  guests: unknown;
};
export type SavedStory = StoryPlace & { version: number; model: string };
export type State = { load: () => SavedStory | null; save: (place: StoryPlace) => void };

function readSaved(file: string): SavedStory {
  try {
    const saved: SavedStory | null = JSON.parse(fs.readFileSync(file, "utf8"));
    if (saved?.version !== STATE_VERSION) throw new Error(`it isn't version ${STATE_VERSION}`);
    return saved;
  } catch (error) {
    throw new Error(`the story saved in ${file} can't be read: ${(error as Error).message}. Not starting it over (see apps/api/deploy/README.md)`);
  }
}

export function openState({ file, model, log = (line) => console.error(line) }: { file: string | null; model: string; log?: (line: string) => void }): State {
  return {
    load: () => {
      const saved = file && fs.existsSync(file) ? readSaved(file) : null;
      return saved?.model === model ? saved : null;
    },
    save: (place) => {
      if (!file) return;
      try {
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(`${file}.tmp`, JSON.stringify({ version: STATE_VERSION, model, ...place }), { flush: true });
        fs.renameSync(`${file}.tmp`, file);
      } catch (error) {
        log(`couldn't save the story to ${file}: ${(error as Error).message}`);
      }
    },
  };
}
