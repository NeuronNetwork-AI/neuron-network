import { test } from "node:test";
import assert from "node:assert/strict";
import F from "../../site/checkup/fix.js";
import { found } from "../../../tests/shared/found.ts";

const OWNER = "So11111111111111111111111111111111111111112";
const HASH = "11111111111111111111111111111111";
const accounts = (count: number) => Array.from({ length: count }, (_, i) => ({ account: F.encode(Uint8Array.from({ length: 32 }, () => i + 1)), program: F.TOKEN }));
const revoke = () => found(F.revokeTransactions(OWNER, accounts(1), HASH)[0]);
const altered = (at: number, value: number) => {
  const tx = revoke();
  tx[at] = value;
  return tx;
};

test("each leading 1 of base58 text is one zero byte, both ways", () => {
  assert.deepEqual([...F.decode("112")], [0, 0, 1]);
  assert.equal(F.encode(Uint8Array.from([0, 0, 1])), "112");
});

test("text with a character outside base58 cannot be decoded", () => {
  assert.throws(() => F.decode("1O"), /not base58/);
});

test("text decoding to 31 or 33 bytes is not an address", () => {
  assert.equal(F.isAddress("1".repeat(32)), true);
  assert.equal(F.isAddress("1".repeat(31) + "z"), true);
  assert.equal(F.isAddress("1".repeat(33)), false);
  assert.equal(F.isAddress("z".repeat(32)), false);
});

test("with nothing to revoke there are no transactions", () => {
  assert.deepEqual(F.revokeTransactions(OWNER, [], HASH), []);
});

test("twenty accounts fit one transaction and none or twenty one are refused", () => {
  assert.equal(F.readRevokes(found(F.revokeTransactions(OWNER, accounts(20), HASH)[0])).revokes.length, 20);
  assert.throws(() => F.revokeMessage(OWNER, [], HASH), /1 to 20 accounts/);
  assert.throws(() => F.revokeMessage(OWNER, accounts(21), HASH), /1 to 20 accounts/);
});

test("the wallet itself is refused as a token account to revoke", () => {
  assert.throws(() => F.revokeMessage(OWNER, [{ account: OWNER, program: F.TOKEN }], HASH), /named twice/);
});

test("an account that is not an address is refused", () => {
  assert.throws(() => F.revokeMessage(OWNER, [{ account: "abc", program: F.TOKEN }], HASH), /account isn't an address/);
});

test("a blockhash that is not 32 bytes is refused", () => {
  assert.throws(() => F.revokeMessage(OWNER, accounts(1), "abc"), /blockhash isn't 32 bytes/);
});

test("an empty transaction is too short to read", () => {
  assert.throws(() => F.readRevokes(new Uint8Array(0)), /too short/);
});

test("a transaction with two signature slots is refused", () => {
  assert.throws(() => F.readRevokes(altered(0, 2)), /not one signature/);
});

test("a transaction whose read-only accounts include a token account is refused", () => {
  assert.throws(() => F.readRevokes(altered(67, 2)), /aren't the token programs/);
});

test("a Revoke that names the wallet as the account to revoke is refused", () => {
  const tx = revoke();
  tx[tx.length - 4] = 0;

  assert.throws(() => F.readRevokes(tx), /wrong accounts/);
});

test("an instruction run by something other than the token program is refused", () => {
  const tx = revoke();
  tx[tx.length - 6] = 1;

  assert.throws(() => F.readRevokes(tx), /another program/);
});
