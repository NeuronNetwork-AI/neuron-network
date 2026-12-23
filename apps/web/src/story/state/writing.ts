import type { Work as WorkEvent } from "../feed/events.ts";
import { cutDisplay } from "./cutDisplay.ts";
import { withLine } from "./log.ts";
import type { LineEntry } from "./logEntries.ts";
import { counted } from "./numbers.ts";
import type { StoryState } from "./storyState.ts";

export function goneWork(line: LineEntry): LineEntry {
  return line.work ? { ...line, work: { ...line.work, isGone: true } } : line;
}

export function written(state: StoryState, n: number, text: string): StoryState {
  return withLine(state, n, (line) => {
    const raw = line.raw + text;
    return { ...line, raw, body: cutDisplay(raw, line.isSpeech) };
  });
}

export function writtenAgain(state: StoryState, n: number): StoryState {
  return withLine(state, n, (line) => {
    const soFar = line.txs ? ` · ${counted(line.txs)} transactions on chain` : "";
    const work = { text: `Writing it again${soFar}`, isGone: false };
    return { ...line, raw: "", body: "", work };
  });
}

function doing({ isAgain, isReading }: WorkEvent): string {
  if (isAgain) return "Writing it again";
  return isReading ? "Reading the story so far" : "Writing";
}

export function working(state: StoryState, event: WorkEvent): StoryState {
  return withLine(state, event.n, (line) => {
    const text = event.isOnLane
      ? doing(event)
      : `${doing(event)} · ${counted(event.txs)} transactions on chain`;
    return { ...line, txs: event.txs, work: { text, isGone: false } };
  });
}
