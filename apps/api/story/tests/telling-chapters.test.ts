import test from "node:test";
import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import { found } from "../../../../tests/shared/found.ts";
import type { Picks } from "../ports.ts";
import { INFO, entriesOf, place, told, world } from "./fixtures/world.ts";

const LIMIT = { timeout: 30_000 };
const chaptersAfter = (dir: string) => entriesOf(dir).filter(({ type, chapter }) => type === "chapter" && Number(chapter) > 1).length;

test("the narrator's \"the end\" ends a chapter, but not in a friend's line or in the chapter's first", LIMIT, async (t) => {
  const endings: Record<number, [string, number]> = { 1: ["The end of the road was near.", 0], 2: ['"That was the end!"', 0], 4: ["And that was the end.", 1] };
  for (const [turn, [reply, chapters]] of Object.entries(endings)) {
    const dir = place(t);
    const w = world();
    w.reply = (question, k) => (k === Number(turn) ? reply : null);
    const { story } = await told(dir, w, { turns: 4 });
    await story.run();
    assert.equal(chaptersAfter(dir), chapters, `turn ${turn}`);
  }
});

test("a chapter ends while the model still has 220 tokens of room", LIMIT, async (t) => {
  const first = world();
  await (await told(place(t), first, { turns: 1 })).story.run();
  const { tokens } = found([...first.sessions.values()][0]);
  for (const [room, chapters] of [[220, 0], [219, 1]] as const) {
    const dir = place(t);
    const { story } = await told(dir, world(), { turns: 1, info: { ...INFO, max_seq: tokens.length + room } });
    await story.run();
    assert.equal(chaptersAfter(dir), chapters, `${room} tokens of room`);
  }
});

const saidAgain = async (t: TestContext, { first, again }: { first: number; again: number }) => {
  const w = world();
  let line: string | null = null;
  let turn = 0;
  const { story, events, feed } = await told(place(t), w, { turns: again, info: INFO });
  const emit = feed.emit;
  feed.emit = (event) => {
    if (event.type === "turn") turn = event.n;
    if (event.type === "end" && event.n === first) line = event.line;
    emit(event);
  };
  const isSpeech = first % 3 !== 1;
  let tries = 0;
  w.reply = () => (turn === again && tries++ === 0 ? (isSpeech ? `"${line}"` : line) : null);
  await story.run();
  return events("retry").length;
};

test("a line can't be said again until eight others have been", LIMIT, async (t) => {
  assert.equal(await saidAgain(t, { first: 3, again: 11 }), 1);
  assert.equal(await saidAgain(t, { first: 3, again: 12 }), 0);
});

test("the narrator can't say a line again until four other narrations have been told", LIMIT, async (t) => {
  assert.equal(await saidAgain(t, { first: 1, again: 13 }), 1);
  assert.equal(await saidAgain(t, { first: 1, again: 16 }), 0);
});

test("on the lane a line says which block holds its answer", LIMIT, async (t) => {
  const { story, events } = await told(place(t), world(), { turns: 1, lane: true });
  await story.run();
  assert.equal(found(events("end")[0]).answerSlot, 2);
});

test("a line the record didn't take is never dealt to readers", LIMIT, async (t) => {
  const dealt: (string | undefined)[] = [];
  const picks: Picks = { addLine: ({ type }: { type?: string }) => dealt.push(type), info: () => ({}), toJSON: () => ({}) };
  const { story } = await told(place(t), world(), { turns: 1, picks });
  t.mock.method(found(story.record), "add", () => false);
  await story.run();
  assert.deepEqual(dealt, []);
});
