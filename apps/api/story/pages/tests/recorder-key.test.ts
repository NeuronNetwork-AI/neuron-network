import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { Keypair } from "@solana/web3.js";
import { loadKey, openPages } from "../opening.ts";

const NUMBERS = [...Keypair.fromSeed(new Uint8Array(32).fill(7)).secretKey];
const MIXED = [...NUMBERS.slice(0, 32), ...Keypair.fromSeed(new Uint8Array(32).fill(8)).publicKey.toBytes()];
const NOT_A_KEYPAIR = "--key doesn't hold a keypair's JSON, a list of 64 numbers";

function plainError(open: () => unknown): string {
  try {
    open();
  } catch (error) {
    assert.ok(error instanceof Error && error.cause === undefined && Object.keys(error).length === 0);
    return error.message;
  }
  return assert.fail("the key was taken");
}

for (const [what, value] of [
  ["words in a list", "[made-up-words]"],
  ["a list cut short", JSON.stringify(NUMBERS).slice(0, 40)],
  ["too few numbers", "[1,2,3]"],
  ["the public half of another key", JSON.stringify(MIXED)],
] as const) {
  test(`a recorder's key that holds ${what} is refused by its setting's name`, () => {
    assert.equal(plainError(() => loadKey(value, "--key")), NOT_A_KEYPAIR);
  });
}

test("a recorder's key file that holds no keypair is refused in the same words", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "neuron-recorder-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, "key.json");

  for (const text of ["", "made-up-words", "null", "[1,2,3]"]) {
    fs.writeFileSync(file, text);
    assert.equal(plainError(() => loadKey(file, "--key")), NOT_A_KEYPAIR);
  }
});

test("a value that is no list and names no readable file is refused with the system's code", () => {
  assert.equal(plainError(() => loadKey("made-up-words", "--key")), "--key is neither a keypair's JSON nor a file that can be read (ENOENT)");
});

test("the pages name the settings that hold the recorder's key", () => {
  const settings = { file: "/nonexistent", url: "http://127.0.0.1:9", id: 1, program: undefined, log: null, priority: 0 };

  assert.equal(plainError(() => openPages({ ...settings, key: "[1]" })), "The recorder's key (PAGES_KEY or PAGES_KEYPAIR) doesn't hold a keypair's JSON, a list of 64 numbers");
});
