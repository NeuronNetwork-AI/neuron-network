import test from "node:test";
import assert from "node:assert/strict";
import { reportsFrom, served } from "../../tests/fixtures/served.ts";
import type { Given } from "../../tests/fixtures/served.ts";

const REPORTS = reportsFrom({ file: null, take: assert.fail, list: assert.fail, pending: assert.fail });

test("small downloads that have ended don't make room for a fifth big one", { timeout: 10_000 }, async (t) => {
  let arrived = 0;
  let fourArrived = (): void => {};
  const four = new Promise<void>((resolve) => (fourArrived = resolve));
  const answer: Given["answer"] = (req, res) => {
    if (!req.url?.startsWith("/sync/snapshot/")) return res.end("small");
    arrived += 1;
    return arrived === 4 ? fourArrived() : undefined;
  };
  const { ask, send } = await served(t, { answer, reports: REPORTS });
  for (const at of ["/sync", "/sync/blocks", "/sync/genesis.json"]) assert.equal((await ask("GET", at)).text, "small");
  for (let i = 0; i < 4; i += 1) send({ at: "/sync/snapshot/1" }).answer.catch(() => {});
  await four;

  const fifth = await ask("GET", "/sync/snapshot/1");

  assert.deepEqual([fifth.status, fifth.body.error, arrived], [429, "busy", 4]);
});
