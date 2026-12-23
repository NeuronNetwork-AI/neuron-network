import test from "node:test";
import assert from "node:assert/strict";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { StoryEvent } from "../events.ts";
import type { Feed } from "../feed.ts";
import { openFeed } from "../index.ts";
import { found } from "../../../../tests/shared/found.ts";

const event = (fields: object) => fields as StoryEvent;

function viewer(feed: Feed, { url = "/feed", headers = {} }: { url?: string; headers?: Record<string, string> } = {}) {
  const sent: unknown[] = [];
  let left = () => {};
  const req = { url, headers, on: (_: string, fn: () => void) => { left = fn; } } as unknown as IncomingMessage;
  const res = { writeHead: (...head: unknown[]) => sent.push(head), write: (text: string) => sent.push(text) } as unknown as ServerResponse;
  feed.follow(req, res, () => ({ type: "hello" }));
  const events = () => sent.flatMap((x) => (typeof x === "string" && x.includes("data: ") ? [JSON.parse(found(x.split("data: ")[1]))] : []));
  return { sent, events, leave: () => left(), lines: () => events().slice(1).map((e) => e.seq) };
}
const talk = (feed: Feed, n: number) => { for (let i = 0; i < n; i++) feed.emit(event({ type: "text", i })); };

test("a new viewer gets the hello, the recent events and then each one as it happens", () => {
  const feed = openFeed();
  talk(feed, 2);
  const v = viewer(feed);
  talk(feed, 1);
  assert.deepEqual(v.sent[0], [200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache, no-transform", Connection: "keep-alive", "X-Accel-Buffering": "no" }]);
  assert.equal(v.sent[1], "retry: 3000\n\n");
  assert.deepEqual(v.events()[0], { type: "hello", resume: false });
  assert.deepEqual(v.lines(), [1, 2, 3]);
  assert.match(String(v.sent.at(-1)), /^id: 3\ndata: \{"type":"text","i":0,"t":\d+,"seq":3\}\n\n$/);
});

test("a viewer who comes back gets only what they missed, by header or by address", () => {
  const feed = openFeed();
  talk(feed, 5);
  for (const back of [{ headers: { "last-event-id": "3" } }, { url: "/feed?last=3" }]) {
    const v = viewer(feed, back);
    assert.equal(v.events()[0].resume, true);
    assert.deepEqual(v.lines(), [4, 5]);
  }
});

test("a viewer who missed more than the feed still holds, or names an event to come, starts over", () => {
  const feed = openFeed();
  talk(feed, 610);
  assert.deepEqual([viewer(feed).lines().length, viewer(feed).lines()[0]], [600, 11]);
  assert.equal(viewer(feed, { url: "/feed?last=10" }).events()[0].resume, true);
  for (const last of ["9", "611", "0", "x"]) {
    const v = viewer(feed, { url: `/feed?last=${last}` });
    assert.deepEqual([last, v.events()[0].resume, v.lines().length], [last, false, 600]);
  }
});

test("how a line is going has no id and isn't kept for later viewers", () => {
  const feed = openFeed();
  const v = viewer(feed);
  feed.emitLive(event({ type: "work", n: 1 }));
  assert.match(String(v.sent.at(-1)), /^data: \{"type":"work","n":1,"t":\d+\}\n\n$/);
  assert.deepEqual(viewer(feed).lines(), []);
});

test("nothing is sent to a viewer who left", () => {
  const feed = openFeed();
  const v = viewer(feed);
  assert.equal(feed.clients.size, 1);
  v.leave();
  const before = v.sent.length;
  talk(feed, 1);
  assert.deepEqual([feed.clients.size, v.sent.length], [0, before]);
});

test("a feed brought back goes on from the same run and number", () => {
  const feed = openFeed();
  talk(feed, 3);
  const next = openFeed();
  next.restore({ ...JSON.parse(JSON.stringify(feed)), run: "abc", started: 5, other: 1 });
  assert.deepEqual([next.run, next.started], ["abc", 5]);
  talk(next, 1);
  assert.deepEqual(viewer(next, { url: "/feed?last=3" }).lines(), [4]);
  assert.deepEqual(Object.keys(next.toJSON()), ["run", "started", "seq", "backlog"]);
});

test("a feed being recorded keeps every event, and any other keeps none", () => {
  const recording = openFeed({ recording: true });
  talk(recording, 1);
  recording.emitLive(event({ type: "work" }));
  assert.deepEqual(recording.recorded.map((e) => e.type), ["text", "work"]);
  const plain = openFeed();
  talk(plain, 1);
  assert.deepEqual(plain.recorded, []);
});

test("an idle viewer hears a ping every 15 seconds", (t) => {
  t.mock.timers.enable({ apis: ["setInterval"] });
  const feed = openFeed();
  const v = viewer(feed);
  feed.keepOpen();
  const before = v.sent.length;
  t.mock.timers.tick(14_999);
  assert.equal(v.sent.length, before);
  t.mock.timers.tick(1);
  assert.deepEqual(v.sent.slice(before), [": ping\n\n"]);
});
