import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { place, runServer } from "./server-run.ts";

const LIMIT = { timeout: 60_000 };
const WORDS = "made-up-secret-words";
const NUMBERS = JSON.stringify(Array.from({ length: 64 }, (_, i) => 180 + i));
const OPERATOR = "7fZRpXZvfPGBLoQnAKuMjsrWRY2qVRKk71QkeC4XJ4ot";
const PIECES = ["made-up", "secret-words", "180,181", "182,183"];
const VALUES = [WORDS, `[${WORDS}]`, NUMBERS, NUMBERS.slice(0, 30)];

async function toldWith(t: Parameters<typeof runServer>[0], settings: Record<string, string>) {
  const dir = place(t);
  const run = runServer(t, dir, { args: ["--model", "smollm2-360m-instruct", "--turns", "1", "--record", path.join(dir, "recording.json")], settings: { TERMINAL_STATE: path.join(dir, "state.json"), ...settings } });
  return { code: await run.exited, said: run.said() };
}

function assertUntold(said: string): void {
  for (const piece of PIECES) assert.ok(!said.includes(piece), `it says ${piece}:\n${said}`);
}

function fileWith(t: Parameters<typeof runServer>[0], text: string): string {
  const file = path.join(place(t), "key.json");
  fs.writeFileSync(file, text);
  return file;
}

for (const name of ["LANE_GATE_KEY", "LANE_GATE_KEY_FILE", "LANE_OPERATORS"]) {
  test(`a refused ${name} stops the start by name, and its value isn't repeated`, LIMIT, async (t) => {
    for (const value of VALUES) {
      const { code, said } = await toldWith(t, { ...(name === "LANE_OPERATORS" ? {} : { LANE_OPERATORS: OPERATOR }), [name]: value });

      assert.equal(code, 1);
      assert.ok(said.includes(name), said);
      assertUntold(said);
    }
  });
}

for (const name of ["PAGES_KEY", "PAGES_KEYPAIR"]) {
  test(`a refused ${name} is named, its value isn't repeated, and the story goes on without its pages`, LIMIT, async (t) => {
    for (const value of VALUES) {
      const { code, said } = await toldWith(t, { STORY_PAGES: "1", PAGES_RPC_URL: "http://127.0.0.1:9", [name]: value });

      assert.equal(code, 0);
      assert.match(said, new RegExp(`the story's pages aren't being posted: .*${name}\\b`));
      assertUntold(said);
    }
  });
}

test("what a refused key's file holds isn't repeated either", LIMIT, async (t) => {
  for (const text of [WORDS, `[${WORDS}]`, NUMBERS]) {
    const gate = await toldWith(t, { LANE_OPERATORS: OPERATOR, LANE_GATE_KEY_FILE: fileWith(t, text) });
    const pages = await toldWith(t, { STORY_PAGES: "1", PAGES_RPC_URL: "http://127.0.0.1:9", PAGES_KEYPAIR: fileWith(t, text) });

    assert.deepEqual([gate.code, pages.code], [1, 0]);
    assert.match(gate.said, /LANE_GATE_KEY_FILE/);
    assert.match(pages.said, /PAGES_KEYPAIR/);
    assertUntold(gate.said + pages.said);
  }
});
