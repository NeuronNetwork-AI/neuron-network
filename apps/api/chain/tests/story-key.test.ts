import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { pq } from "../../../../packages/model-client/index.cjs";
import { readSettings } from "../../settings/index.ts";
import { clientOf, MODEL, PAYER, world } from "./fixtures/client.ts";
import { openChain } from "../index.ts";

test("a story key's file that holds another key than the registered one stops the start, and stays as it is", { timeout: 20_000 }, async (t) => {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), "neuron-story-key-"));
  t.after(() => fs.rmSync(work, { recursive: true, force: true }));
  const file = path.join(work, "keys", "story.pq.json");
  fs.mkdirSync(path.dirname(file), { mode: 0o700 });
  await pq.load();
  pq.PqKey.readOrCreate(file);
  const before = fs.readFileSync(file, "utf8");
  const told = world({ registered: new Map([[PAYER.publicKey.toBase58(), Buffer.alloc(32, 9)]]) });
  const { chain: settings } = readSettings({ argv: ["--post-quantum-keys"], env: { TERMINAL_WORK: work } });

  await assert.rejects(openChain({ settings, model: MODEL, voices: ["ben"], hasReaders: false, log: () => {}, client: clientOf(told) }), /story\.pq\.json holds another one\. The chain requires that key/);

  assert.deepEqual([fs.readdirSync(path.dirname(file)), fs.readFileSync(file, "utf8")], [["story.pq.json"], before]);
});
