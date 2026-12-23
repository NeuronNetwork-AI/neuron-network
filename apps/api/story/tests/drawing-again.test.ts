import test from "node:test";
import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import { DONE } from "../../../../packages/lane-client/lane.cjs";
import { found } from "../../../../tests/shared/found.ts";
import { CHAT_MAX_NEW, drawLine } from "../drawing.ts";
import type { DrawParts } from "../drawing.ts";
import type { StoryEvent } from "../events.ts";
import type { Listener } from "../ports.ts";

const KEYS = ["ben's key"];
const bytesOf = (text: string) => [...Buffer.from(text)];

function drawing(answers: string[], { checked = false, afterProgress = () => {} }: { checked?: boolean; afterProgress?: () => void } = {}) {
  const did: unknown[][] = [];
  const shown: StoryEvent[] = [];
  const live: StoryEvent[] = [];
  const session = {
    model: { vocab: Array.from({ length: 256 }, (_, i) => Buffer.from([i])) },
    text: (tokens: number[]) => Buffer.from(tokens).toString(),
    rewind: async (to: number) => did.push(["rewind", to]),
    append: async (...given: unknown[]) => did.push(["append", ...given]),
    run: async ({ onTokens, onProgress }: Listener) => {
      const tokens = bytesOf(found(answers.shift()));
      for (const token of tokens) onTokens([token]);
      for (const sent of [1, 2, 3]) {
        onProgress?.({ sent, writing: true });
        afterProgress();
      }
      return { tokens, done: DONE.ended, sent: 3, ms: 1, slots: [] };
    },
  };
  const feed = { emit: (event: StoryEvent) => shown.push(event), emitLive: (event: StoryEvent) => live.push(event) };
  const plan = { n: 5, kind: "speech", who: { id: "ben", name: "Ben" }, seed: 1, checked };
  const parts = { feed, session, plan, prompt: [7, 8, 9], replyStart: 40, recent: [], cosigners: KEYS, lane: false } as unknown as DrawParts;
  return { did, shown, live, drawn: drawLine(parts) };
}

test("a line drawn again starts from the same place, signed by the same character", async () => {
  const { did, drawn } = drawing(["Nobody speaks", '"Hello there!"']);
  const { line, steps, dropped } = await drawn;
  assert.deepEqual({ line, steps, dropped }, { line: "Hello there!", steps: 6, dropped: ["empty"] });
  assert.deepEqual(did, [["rewind", 39], ["append", [9], CHAT_MAX_NEW, KEYS]]);
});

test("a letter that arrives in two pieces is shown whole", async () => {
  const { shown, drawn } = drawing(['"The café! Yes!"']);
  await drawn;
  assert.equal(shown.map((event) => ("text" in event ? event.text : undefined)).join(""), "The café! Yes!");
});

test("the friends' own lines are not held to the readers' word list", async () => {
  assert.equal((await drawing(['"Oh shit!"']).drawn).line, "Oh shit!");
  assert.deepEqual((await drawing(Array(3).fill('"Oh shit!"'), { checked: true }).drawn).dropped, ["blocked", "blocked", "blocked"]);
});

test("viewers hear once a second how far a line is", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: 5000 });
  const { live, drawn } = drawing(['"Hello there!"'], { afterProgress: () => t.mock.timers.tick(500) });
  await drawn;
  const work = { type: "work", n: 5, phase: "writing", again: false, lane: undefined };
  assert.deepEqual(live, [{ ...work, txs: 1 }, { ...work, txs: 3 }]);
});
