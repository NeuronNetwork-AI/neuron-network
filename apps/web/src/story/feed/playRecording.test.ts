import { describe, expect, test } from "vite-plus/test";
import { playRecording } from "./playRecording.ts";
import type { RecordedEvent } from "./recording.ts";

const EVENTS: readonly RecordedEvent[] = [
  { at: 1000, event: { type: "pause" } },
  { at: 1400, event: { type: "retry", n: 1 } },
  { at: 60_000, event: { type: "other" } },
];

async function played(isPaced: boolean): Promise<string[]> {
  const told: string[] = [];
  let rounds = 0;
  await playRecording(EVENTS, {
    isPaced,
    isPlaying: () => rounds < 2,
    wait: async (ms) => {
      told.push(`wait ${ms}`);
      if (ms === 10_000) rounds += 1;
    },
    begin: () => told.push("begin"),
    hear: (event) => told.push(event.type),
    end: () => told.push("end"),
  });
  return told;
}

describe("replaying the recording", () => {
  test("keeps its pacing, caps long gaps, pauses at the end and starts again", async () => {
    const round = ["begin", "pause", "wait 400", "retry", "wait 2500", "other", "end"];

    expect(await played(true)).toEqual([...round, "wait 10000", ...round, "wait 10000"]);
  });

  test("tells it all at once, one time, to a reader who prefers less motion", async () => {
    expect(await played(false)).toEqual(["begin", "pause", "retry", "other"]);
  });
});
