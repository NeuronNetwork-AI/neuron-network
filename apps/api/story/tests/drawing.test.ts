import test from "node:test";
import assert from "node:assert/strict";
import { DONE } from "../../../../packages/lane-client/lane.cjs";
import { drawLine } from "../drawing.ts";
import type { DrawParts } from "../drawing.ts";
import type { StoryEvent } from "../events.ts";
import type { Listener } from "../ports.ts";
import { found } from "../../../../tests/shared/found.ts";

const VOCAB = ['"Look', " at", " the", ' kite!"', " Ben"].map((word) => Buffer.from(word));
const WHO = { id: "ben", name: "Ben" };

function drawing(answers: number[][], recent: string[] = []) {
  const events: StoryEvent[] = [];
  const session = {
    model: { vocab: VOCAB },
    text: (tokens: number[]) => tokens.map((token) => VOCAB[token] ?? "").join(""),
    rewind: async () => {},
    append: async () => {},
    run: async ({ onTokens }: Listener) => {
      const tokens = found(answers.shift());
      onTokens(tokens);
      return { tokens, done: DONE.ended, sent: tokens.length, ms: 1, slots: [] };
    },
  };
  const plan = { n: 5, kind: "speech", who: WHO, seed: 1, checked: false };
  const feed = { emit: (event: StoryEvent) => events.push(event), emitLive: () => {} };
  const parts = { feed, session, plan, prompt: [1], replyStart: 9, recent, cosigners: [], lane: true } as unknown as DrawParts;
  return { events, drawn: drawLine(parts) };
}

test("a line is kept up to its closing quote, and shown as it is written", async () => {
  const { events, drawn } = drawing([[0, 1, 2, 3, 4]]);
  const { line, kept, dropped } = await drawn;
  assert.deepEqual({ line, kept, dropped }, { line: "Look at the kite!", kept: 4, dropped: [] });
  assert.equal(events.map((event) => "text" in event ? event.text : undefined).join(""), "Look at the kite!");
});

test("a turn fails on a token the model doesn't have, and tells no line without it", async () => {
  const { events, drawn } = drawing([[0, 1, 99, 3]]);
  await assert.rejects(drawn);
  assert.deepEqual(events, []);
});
