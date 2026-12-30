import { expect, test } from "vite-plus/test";
import { encode } from "./base58.ts";
import { revokeMessage, revokeTransactions } from "./revoke.ts";
import { TOKEN, TOKEN_2022 } from "./tokenPrograms.ts";
import * as bytes from "./transactions.testing.ts";
import { CLOCK, hexOf, OWNER, RENT, VOTE, ZERO_HASH } from "./transactions.testing.ts";

const VOTE_APPROVAL = { account: VOTE, program: TOKEN };
const numbered = (count: number) =>
  Array.from({ length: count }, (_, index) => ({
    account: encode(new Uint8Array(32).fill(index + 1)),
    program: TOKEN,
  }));

test("one approval becomes exactly these bytes: an empty signature and one Revoke", () => {
  const transactions = revokeTransactions(OWNER, [VOTE_APPROVAL], ZERO_HASH);

  expect(transactions.map(hexOf)).toEqual([bytes.ONE_REVOKE_HEX]);
});

test("accounts of both token programs share one transaction, each revoked by its own", () => {
  const approvals = [VOTE_APPROVAL, { account: RENT, program: TOKEN_2022 }];

  const [transaction = new Uint8Array()] = revokeTransactions(OWNER, approvals, CLOCK);

  expect(hexOf(transaction)).toBe(
    [
      "01",
      bytes.EMPTY_SIGNATURE_HEX,
      "010002",
      "05",
      bytes.OWNER_HEX,
      bytes.VOTE_HEX,
      bytes.RENT_HEX,
      bytes.TOKEN_HEX,
      bytes.TOKEN_2022_HEX,
      bytes.CLOCK_HEX,
      "02",
      "030201000105",
      "040202000105",
    ].join(""),
  );
});

test("forty five approvals go twenty to a transaction, each within Solana's 1,232 bytes", () => {
  const transactions = revokeTransactions(OWNER, numbered(45), ZERO_HASH);

  expect(transactions.map(({ length }) => length)).toEqual([926, 926, 356]);
});

test.for([
  ["an owner that is not an address", "nope", [VOTE_APPROVAL], "owner isn't an address"],
  ["no accounts", OWNER, [], "1 to 20 accounts in one transaction"],
  ["twenty one accounts", OWNER, numbered(21), "1 to 20 accounts in one transaction"],
  [
    "another program than a token program",
    OWNER,
    [{ account: VOTE, program: ZERO_HASH }],
    "not a token program",
  ],
  [
    "an account that is not an address",
    OWNER,
    [{ account: "abc", program: TOKEN }],
    "account isn't",
  ],
  ["an account named twice", OWNER, [VOTE_APPROVAL, VOTE_APPROVAL], "named twice"],
  ["the wallet as a token account", OWNER, [{ account: OWNER, program: TOKEN }], "named twice"],
] as const)("%s is refused", ([, owner, approvals, why]) => {
  expect(() => revokeMessage(owner, approvals, ZERO_HASH)).toThrow(why);
});

test("a blockhash that is not 32 bytes is refused", () => {
  expect(() => revokeMessage(OWNER, [VOTE_APPROVAL], "abc")).toThrow("blockhash isn't 32 bytes");
});
