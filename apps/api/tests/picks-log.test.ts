import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { freePort, place, runServer } from "./server-run.ts";

test("the log of picks is served from the file its setting names, while picks are closed", { timeout: 60_000 }, async (t) => {
  const dir = place(t);
  const log = path.join(dir, "elsewhere.jsonl");
  fs.writeFileSync(log, '{"type":"picks"}\n');
  const args = ["--port", String(await freePort()), "--pause-ms", "600000"];
  const run = runServer(t, dir, { args, settings: { TERMINAL_PICKS: log } });

  const answer = await fetch(`${await run.url()}/feed/picks`);

  assert.deepEqual([answer.status, await answer.text()], [200, '{"type":"picks"}\n']);
});
