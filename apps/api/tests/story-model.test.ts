import assert from "node:assert/strict";
import { test } from "node:test";
import { place, runServer } from "./server-run.ts";
import type { Run } from "./server-run.ts";

const LIMIT = { timeout: 60_000 };
const MISSING = { STAND_INS_BREAK: "the model" };
const FETCH = "NEURON_FETCH_SMOLLM2=1 npm run model:fetch";
const convert = (model: string): string => `npm run model -- convert --hf ${model} --ctx 2048`;
const read = (run: Run): unknown => run.steps().find(([step]) => step === "read the model")?.[1];

test("with no options and no settings the story is written by SmolLM2", LIMIT, async (t) => {
  const run = runServer(t, place(t), { settings: MISSING });

  await run.exited;

  assert.equal(read(run), "smollm2-360m-instruct");
});

test("a start without the model stops, and says how to download and convert it", LIMIT, async (t) => {
  const run = runServer(t, place(t), { settings: MISSING });

  assert.equal(await run.exited, 1);

  assert.match(run.said(), /the model was made to fail/);
  assert.ok(run.said().includes(FETCH), run.said());
  assert.ok(run.said().includes(convert("smollm2-360m-instruct")), run.said());
});

test("a start without another chat model says how to convert that one, and not how to download SmolLM2", LIMIT, async (t) => {
  const run = runServer(t, place(t), { args: ["--model", "qwen3-1.7b"], settings: MISSING });

  assert.equal(await run.exited, 1);

  assert.equal(read(run), "qwen3-1.7b");
  assert.ok(run.said().includes(convert("qwen3-1.7b")), run.said());
  assert.equal(run.said().includes(FETCH), false);
});

const SMALL = [
  { by: "NEURON_MODEL", settings: { NEURON_MODEL: "stories15M" }, args: [], model: "stories15M" },
  { by: "--model", settings: {}, args: ["--model", "stories260K"], model: "stories260K" },
];
for (const { by, model, ...given } of SMALL) {
  test(`a small story model named by ${by} is refused by name, before anything starts`, LIMIT, async (t) => {
    const run = runServer(t, place(t), given);

    assert.equal(await run.exited, 1);

    assert.match(run.said(), new RegExp(`Error: NEURON_MODEL or --model names a chat model, such as smollm2-360m-instruct, and ${model} isn't one`));
    assert.deepEqual(run.steps(), []);
  });
}
