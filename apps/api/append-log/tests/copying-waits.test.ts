import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";
import test from "node:test";
import { copyLog } from "../index.ts";
import { scratch } from "./fixtures/logs.ts";

const WAIT_MS = 200;
const TIMER_SLACK_MS = 20;

test("turned away for asking too fast, it waits before asking again", { timeout: 10_000 }, async (t) => {
  const askedAt: number[] = [];
  const server = http.createServer((_req, res) => {
    askedAt.push(performance.now());
    res.writeHead(askedAt.length <= 2 ? 429 : 404).end("{}");
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  await copyLog({ base, route: "/feed/story", header: "story", out: scratch(t), waitMs: WAIT_MS });

  const [first = 0, second = 0, third = 0] = askedAt;
  const waits = [second - first, third - second];
  assert.equal(askedAt.length, 3);
  assert.ok(waits.every((wait) => wait >= WAIT_MS - TIMER_SLACK_MS), `waited ${waits.join(" and ")} ms`);
});
