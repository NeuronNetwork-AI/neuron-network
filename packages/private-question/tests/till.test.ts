import assert from "node:assert/strict";
import { test } from "node:test";
import { found } from "../../../tests/shared/found.ts";
import { toHex } from "../bytes.ts";
import type { Bytes } from "../bytes.ts";
import { blindTokens, finishTokens, Till } from "../tokens/index.ts";
import { isKeyWornOut } from "../tokens/till.ts";
import { refusedAs } from "./a-question.ts";

const START = 1_800_000_000_000;
const DAY = 86_400_000;

async function tokensFrom(till: Till): Promise<Bytes[]> {
  const { request, kept } = await blindTokens(till.key);
  return finishTokens(till.key, kept, await till.sign(request));
}

test("a device gets five different tokens, and each can be spent once", async () => {
  const till = await Till.open(START);
  const tokens = await tokensFrom(till);
  const [token] = tokens.map(found);

  assert.equal(new Set(tokens.map(toHex)).size, 5);
  for (const one of tokens) assert.deepEqual([one.length, await till.takes(one), till.isSpent(one)], [162, true, false]);
  till.spend(found(token));
  assert.deepEqual(tokens.map((one) => till.isSpent(one)), [true, false, false, false, false]);
});

test("the till never sees a token's number, its proof or anything else of it when it signs", async () => {
  const till = await Till.open(START);
  const { request, kept } = await blindTokens(till.key);
  const response = await till.sign(request);
  const seen = toHex(request) + toHex(response);

  for (const token of finishTokens(till.key, kept, response).map(toHex)) {
    assert.equal(seen.includes(token.slice(4, 68)), false);
    assert.equal(seen.includes(token.slice(196, 260)), false);
  }
});

test("a token from another till, or a part of one, isn't taken", async () => {
  const [till, another] = [await Till.open(START), await Till.open(START)];
  const [foreign] = (await tokensFrom(another)).map(found);

  assert.deepEqual([await till.takes(found(foreign)), till.isSpent(found(foreign))], [false, true]);
  assert.equal(await till.takes(found(foreign).slice(0, 40)), false);
});

test("a key signs for a day, and its tokens are taken for one day more", async () => {
  const till = await Till.open(START);
  const first = toHex(till.key);
  const [early, spent] = (await tokensFrom(till)).map(found);
  till.spend(found(spent));
  await till.changeKeyIfDue(START + DAY - 1);
  assert.equal(toHex(till.key), first);

  await till.changeKeyIfDue(START + DAY);
  assert.notEqual(toHex(till.key), first);
  assert.deepEqual([await till.takes(found(early)), till.isSpent(found(early)), till.isSpent(found(spent))], [true, false, true]);

  await till.changeKeyIfDue(START + 2 * DAY);
  assert.equal(await till.takes(found(early)), false);
});

test("a device notices tokens signed with another key than the one it was shown", async () => {
  const [till, another] = [await Till.open(START), await Till.open(START)];
  const { request, kept } = await blindTokens(another.key);
  const forThisTill = (await blindTokens(till.key)).request;
  const moved = new Uint8Array([...forThisTill.slice(0, 3), ...request.slice(3)]);

  const signed = await till.sign(moved);

  assert.throws(() => finishTokens(another.key, kept, signed), refusedAs("not-tokens"));
});

test("a request of another size, for another key, or with points that aren't points, is refused", async () => {
  const till = await Till.open(START);
  const { request, kept } = await blindTokens(till.key);
  const longer = new Uint8Array([...request, 0]);
  const notPoints = request.slice().fill(255, 5);
  const forAnotherKey = request.slice().fill((request[2] ?? 0) ^ 1, 2, 3);

  for (const wrong of [longer, request.slice(0, -1), notPoints, forAnotherKey, new Uint8Array(0)]) await assert.rejects(till.sign(wrong), refusedAs("not-tokens"));
  assert.throws(() => finishTokens(till.key, kept, new Uint8Array(3)), refusedAs("not-tokens"));
});

test("a key is also changed after 500,000 tokens, so the list of spent ones stays small", () => {
  assert.deepEqual([499_999, 500_000].map((signed) => isKeyWornOut({ since: START, signed }, START)), [false, true]);
});
