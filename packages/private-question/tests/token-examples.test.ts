import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fromHex, toHex } from "../bytes.ts";
import { finishTokens, isGenuine, signBlinded } from "../tokens/index.ts";

type Example = { secretKey: string; publicKey: string; challenge: string; blinds: string[]; request: string; response: string; tokens: string[] };

const { examples }: { examples: Example[] } = JSON.parse(readFileSync(new URL("token-examples.json", import.meta.url), "utf8"));
const HEADER = 10;
const POINT = 64;
const INPUT = 196;
const PROOF = 128;

const keysOf = ({ secretKey, publicKey }: Example) => ({ secretKey: fromHex(secretKey), publicKey: fromHex(publicKey) });
const keptIn = ({ tokens, blinds, request }: Example) =>
  tokens.map((token, at) => ({ input: fromHex(token.slice(0, INPUT)), blind: fromHex(blinds[at] ?? ""), blinded: fromHex(request.slice(HEADER + at * POINT, HEADER + (at + 1) * POINT)) }));

test("the draft standard's answers give the draft standard's tokens", () => {
  assert.equal(examples.length, 5);
  for (const example of examples) {
    const tokens = finishTokens(fromHex(example.publicKey), keptIn(example), fromHex(example.response));
    assert.deepEqual(tokens.map(toHex), example.tokens);
  }
});

test("the draft standard's requests are signed to the same points", () => {
  for (const example of examples) {
    const response = toHex(signBlinded(keysOf(example), fromHex(example.request)));
    assert.equal(response.slice(0, -PROOF), example.response.slice(0, -PROOF));
    assert.deepEqual(finishTokens(fromHex(example.publicKey), keptIn(example), fromHex(response)).map(toHex), example.tokens);
  }
});

test("the draft standard's tokens are genuine, and not with a byte changed or another challenge", async () => {
  for (const example of examples) {
    const [keys, challenge] = [keysOf(example), fromHex(example.challenge)];
    for (const token of example.tokens) assert.equal(await isGenuine(fromHex(token), keys, challenge), true);
    const [token = ""] = example.tokens;
    for (const at of [0, 2, 34, 66, 98, 161]) {
      const changed = fromHex(token);
      changed[at] = (changed[at] ?? 0) ^ 1;
      assert.equal(await isGenuine(changed, keys, challenge), false, `byte ${at}`);
    }
    assert.equal(await isGenuine(fromHex(token), keys, challenge.slice(1)), false);
  }
});
