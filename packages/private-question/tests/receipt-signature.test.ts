import test from "node:test";
import assert from "node:assert";
import { createPublicKey, verify } from "node:crypto";
import { randomBytes } from "../bytes.ts";
import { isSignedBy, pairOf, signLeaf } from "../receipt/index.ts";
import { ANNA, BO } from "./a-receipt.ts";

const KEY_START = "302a300506032b6570032100";

test("a machine signs the leaf behind words that say what it is for", () => {
  const leaf = randomBytes(32);

  const signature = signLeaf(leaf, ANNA.key);

  const key = createPublicKey({ key: Buffer.from(KEY_START + ANNA.machine, "hex"), format: "der", type: "spki" });
  assert.equal(verify(null, Buffer.concat([Buffer.from("neuron-private-receipt-v1 signature"), leaf]), key, signature), true);
  assert.equal(verify(null, leaf, key, signature), false);
});

test("a signature counts only for its own machine and leaf", () => {
  const leaf = randomBytes(32);
  const signature = signLeaf(leaf, ANNA.key);

  assert.equal(isSignedBy(ANNA.machine, leaf, signature), true);
  assert.equal(isSignedBy(BO.machine, leaf, signature), false);
  assert.equal(isSignedBy(ANNA.machine, randomBytes(32), signature), false);
});

test("a key that anyone could sign for is refused", () => {
  const nobodysKey = `01${"00".repeat(31)}`;
  const forged = new Uint8Array(64);
  forged[0] = 1;

  assert.equal(isSignedBy(nobodysKey, randomBytes(32), forged), false);
});

test("a pair is two machines, in the same order whoever names them", () => {
  assert.deepEqual(pairOf("0b", "0a"), ["0a", "0b"]);
  assert.deepEqual(pairOf("0a", "0b"), ["0a", "0b"]);
  assert.throws(() => pairOf("0a", "0a"), { refusal: "same-machine-twice" });
});
