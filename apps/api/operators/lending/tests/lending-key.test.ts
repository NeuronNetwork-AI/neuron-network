import test from "node:test";
import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Keypair } from "@solana/web3.js";
import { gateKey } from "../gate.ts";
import { failsUntilFixed } from "../../../../../tests/shared/fails-until-fixed.ts";

const KEY = Keypair.fromSeed(new Uint8Array(32).fill(7));
const NUMBERS = Array.from(KEY.secretKey);
const NOT_A_KEYPAIR = "The gate key isn't a keypair's JSON, a list of 64 numbers";

function keyFile(t: TestContext, text: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lending-key-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, "gate.json");
  fs.writeFileSync(file, text);
  return file;
}

function refusalOf(env: Parameters<typeof gateKey>[0]): string {
  try {
    gateKey(env);
  } catch (error) {
    assert.ok(error instanceof Error);
    return error.message;
  }
  return assert.fail("the key was taken");
}

test("a key pasted with a line break after it is taken", () => {
  assert.equal(gateKey({ LANE_GATE_KEY: `${JSON.stringify(NUMBERS)}\n` })?.publicKey.toBase58(), KEY.publicKey.toBase58());
});

test("a key setting left empty beside a key file uses the file", (t) => {
  const env = { LANE_GATE_KEY_FILE: keyFile(t, JSON.stringify(NUMBERS)), LANE_GATE_KEY: "" };

  assert.equal(gateKey(env)?.publicKey.toBase58(), KEY.publicKey.toBase58());
});

for (const [what, text] of [
  ["an address", KEY.publicKey.toBase58()],
  ["null", "null"],
  ["an object of numbers", JSON.stringify({ ...NUMBERS })],
  ["one number too few", JSON.stringify(NUMBERS.slice(1))],
  ["one number too many", JSON.stringify([...NUMBERS, 0])],
  ["only spaces", "  "],
] as const) {
  test(`a key setting that holds ${what} is refused in plain words`, () => {
    assert.equal(refusalOf({ LANE_GATE_KEY: text }), NOT_A_KEYPAIR);
  });
}

test("a key whose public half belongs to another key is refused", () => {
  const mixed = [...NUMBERS.slice(0, 32), ...Keypair.fromSeed(new Uint8Array(32).fill(8)).publicKey.toBytes()];

  assert.equal(refusalOf({ LANE_GATE_KEY: JSON.stringify(mixed) }), NOT_A_KEYPAIR);
});

test("a key cut short in the pasting is refused without printing any of it", () => {
  const said = refusalOf({ LANE_GATE_KEY: JSON.stringify(NUMBERS).slice(0, 40) });

  assert.deepEqual(said.match(/\d+/g), ["64"]);
});

test("a key file that can't be read is refused by its setting's name, with the system's code", (t) => {
  const folder = path.dirname(keyFile(t, ""));

  assert.equal(refusalOf({ LANE_GATE_KEY_FILE: "/no/such/gate.json" }), "LANE_GATE_KEY_FILE names a file that can't be read (ENOENT)");
  assert.equal(refusalOf({ LANE_GATE_KEY_FILE: folder }), "LANE_GATE_KEY_FILE names a file that can't be read (EISDIR)");
});

test("an empty key file is refused", failsUntilFixed("an empty gate key file starts the service with no gate key, so every linked machine is paused", async (t: TestContext) => {
  const file = keyFile(t, "");

  assert.throws(() => gateKey({ LANE_GATE_KEY_FILE: file }));
}));
