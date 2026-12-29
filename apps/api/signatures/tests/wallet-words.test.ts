import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { newWords, readWords, wordsToSign } from "../index.ts";

type Example = { name: string; lines: string[]; fields: object | null };

const EXAMPLES = new URL("../../../chain/node/tests/fixtures/wallet-words.json", import.meta.url);
const examples = JSON.parse(fs.readFileSync(EXAMPLES, "utf8")) as Example[];
const SAYING = {
  site: "https://neuronnetwork.dev",
  wallet: "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU",
  statement: "Sign in as a NEURON holder.",
  chain: "5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d",
  now: Date.parse("2026-12-29T14:05:09.120Z"),
};

test("there are as many shared examples as the node reads", () => {
  assert.equal(examples.length, 15);
});

for (const { name, lines, fields } of examples) {
  test(`the server reads the node's example as the node does: ${name}`, () => {
    assert.deepEqual(readWords(lines.join("\n")), fields);
  });
}

test("new words count for five minutes from now, with a nonce of their own", () => {
  const first = newWords(SAYING);
  const second = newWords(SAYING);

  assert.deepEqual([first.issuedAt, first.expiresAt], ["2026-12-29T14:05:09.120Z", "2026-12-29T14:10:09.120Z"]);
  assert.match(first.nonce, /^[0-9a-f]{16}$/);
  assert.notEqual(first.nonce, second.nonce);
  assert.deepEqual(readWords(wordsToSign(first).sign), first);
});

test("a wallet with a sign-in of its own is given the same words as fields", () => {
  const { signIn } = wordsToSign({ ...newWords(SAYING), nonce: "3f9a1c7e5b2d4860" });

  assert.deepEqual(signIn, {
    domain: "neuronnetwork.dev",
    address: "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU",
    statement: "Sign in as a NEURON holder.",
    uri: "https://neuronnetwork.dev",
    version: "1",
    nonce: "3f9a1c7e5b2d4860",
    issuedAt: "2026-12-29T14:05:09.120Z",
    expirationTime: "2026-12-29T14:10:09.120Z",
    resources: ["urn:neuron:chain:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d"],
  });
});

test("what isn't text, or is longer than any page makes, isn't read", () => {
  const text = (examples[0] as Example).lines.join("\n");

  for (const other of [undefined, null, 7, [text], "", text.replace("Link machine", "Link machine ".repeat(60))]) assert.equal(readWords(other), null);
});
