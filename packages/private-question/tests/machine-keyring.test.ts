import test from "node:test";
import assert from "node:assert";
import { MachineKeyring, makeMachineKeys } from "../index.ts";
import { found } from "../../../tests/shared/found.ts";
import { aQuestion, ask, refusedAs } from "./a-question.ts";

const DAY = 86_400;
const NOW = 1_800_000_000;

test("a question waiting for the old key opens for 24 hours after the key was replaced, and never after", async () => {
  const { machines, locked } = await ask();
  const ring = new MachineKeyring(found(machines[0]).keys);
  ring.replace((await makeMachineKeys()).keys, NOW);

  assert.deepStrictEqual((await ring.open(locked, "machine-0", NOW + DAY - 1)).question, aQuestion());
  await assert.rejects(ring.open(locked, "machine-0", NOW + DAY), refusedAs("damaged"));
  await assert.rejects(ring.open(locked, "machine-0", NOW), refusedAs("damaged"));
});

test("a question locked for the new key opens, and one for another machine is still told apart", async () => {
  const { machines, locked } = await ask();
  const ring = new MachineKeyring((await makeMachineKeys()).keys);
  ring.replace(found(machines[0]).keys, NOW);

  assert.deepStrictEqual((await ring.open(locked, "machine-0", NOW)).question, aQuestion());
  await assert.rejects(ring.open(locked, "stranger", NOW), refusedAs("not-for-this-machine"));
});
