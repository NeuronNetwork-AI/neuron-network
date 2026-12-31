import { expect, test } from "vite-plus/test";
import { readRevokes } from "./readRevokes.ts";
import { TOKEN } from "./tokenPrograms.ts";
import { bytesOf, ONE_REVOKE_HEX, OWNER, VOTE } from "./transactions.testing.ts";

const SIGNATURES = 0;
const SIGNERS = 65;
const READONLY_SIGNERS = 66;
const READONLY_OTHERS = 67;
const PROGRAM_AT = 198;
const ACCOUNT_AT = 200;
const WALLET_AT = 201;
const DATA = 203;

function changed(at: number, value: number): Uint8Array {
  const transaction = bytesOf(ONE_REVOKE_HEX);
  transaction[at] = value;
  return transaction;
}

const ending = (instruction: string) =>
  bytesOf(`${ONE_REVOKE_HEX.slice(0, -"020201000105".length)}${instruction}`);

test("a Revoke by one wallet reads back as its signer and account", () => {
  expect(readRevokes(bytesOf(ONE_REVOKE_HEX))).toEqual({
    signer: OWNER,
    revokes: [{ account: VOTE, program: TOKEN }],
  });
});

test.for<[string, Uint8Array, string]>([
  ["two signature slots", changed(SIGNATURES, 2), "not one signature"],
  ["a second signer", changed(SIGNERS, 2), "not signed by one wallet alone"],
  ["a read-only signer", changed(READONLY_SIGNERS, 1), "not signed by one wallet alone"],
  ["a token account among the read-only", changed(READONLY_OTHERS, 2), "aren't the token programs"],
  ["no read-only program", changed(READONLY_OTHERS, 0), "aren't the token programs"],
  ["an instruction for another program", changed(PROGRAM_AT, 1), "another program"],
  ["a Transfer", changed(DATA, 3), "isn't Revoke"],
  ["a SetAuthority", changed(DATA, 6), "isn't Revoke"],
  ["more data after Revoke", ending("02020100020505"), "isn't Revoke"],
  ["a third account", ending("02030100010105"), "wrong accounts"],
  ["another account than the wallet second", changed(WALLET_AT, 1), "wrong accounts"],
  ["the wallet as the account revoked", changed(ACCOUNT_AT, 0), "wrong accounts"],
  ["the program as the account revoked", changed(ACCOUNT_AT, 2), "wrong accounts"],
  ["a byte left over", bytesOf(`${ONE_REVOKE_HEX}00`), "bytes left over"],
  ["a missing last byte", bytesOf(ONE_REVOKE_HEX.slice(0, -2)), "too short"],
  ["nothing at all", new Uint8Array(), "too short"],
])("a transaction with %s is refused", ([, transaction, why]) => {
  expect(() => readRevokes(transaction)).toThrow(why);
});
