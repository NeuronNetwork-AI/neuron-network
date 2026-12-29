import { expect, test } from "vite-plus/test";
import { ENDS } from "./Address.tsx";
import { decode, encode, isAddress } from "./base58.ts";
import { FIXTURES, fixture, oldDetect, oldFix, textsIn } from "./oldCode.testing.ts";
import { parseDelegate } from "./parsePermissions.ts";
import { readRevokes } from "./readRevokes.ts";
import { PER_TRANSACTION, revokeMessage, revokeTransactions } from "./revoke.ts";
import { TOKEN, TOKEN_2022 } from "./tokenPrograms.ts";
import { CLOCK, hexOf, OWNER, RENT, VOTE, ZERO_HASH } from "./transactions.testing.ts";

const old = oldFix();

const ODD_TEXTS = [
  "",
  " ",
  "1",
  "11",
  "112",
  "z",
  "0",
  "O",
  "I",
  "l",
  "1O",
  "abc",
  "undefined",
  "null",
  "1".repeat(31),
  "1".repeat(32),
  "1".repeat(33),
  "1".repeat(44),
  "1".repeat(45),
  `${"1".repeat(31)}z`,
  "z".repeat(32),
  "z".repeat(43),
  "z".repeat(44),
  "z".repeat(200),
  `${OWNER} `,
  ` ${OWNER}`,
  `${OWNER}\n`,
  '<img src=x onerror="alert(1)">',
  "Ünïcode😀",
  TOKEN,
  TOKEN_2022,
  OWNER,
  VOTE,
  RENT,
  CLOCK,
];
const TEXTS = [...new Set([...ODD_TEXTS, ...FIXTURES.flatMap((name) => textsIn(fixture(name)))])];

function outcome(run: () => unknown): unknown {
  try {
    return { gave: run() };
  } catch (error) {
    return { refused: error instanceof Error ? error.message : String(error) };
  }
}

const asHex = (transactions: readonly Uint8Array[]) => transactions.map(hexOf);

test("every text decodes, encodes back and counts as an address as the old code had it", () => {
  const read = (run: typeof decode) => TEXTS.map((text) => outcome(() => hexOf(run(text))));

  expect(read(decode)).toEqual(read(old.decode));
  expect(TEXTS.map(isAddress)).toEqual(TEXTS.map(old.isAddress));
  expect(TEXTS.filter(isAddress).length).toBeGreaterThan(100);
});

test("bytes of every length up to a transaction's encode as the old code had it", () => {
  const samples = Array.from({ length: 300 }, (_, length) =>
    Uint8Array.from({ length }, (_, at) => (at < length % 5 ? 0 : (at * 97 + length * 31) % 256)),
  );

  expect(samples.map(encode)).toEqual(samples.map(old.encode));
});

function approvalsIn(name: (typeof FIXTURES)[number]) {
  const { wallet, ...read } = fixture(name);
  const found = JSON.stringify(oldDetect().readPermissions(Object(read).tokenAccounts, wallet));
  const parsed: { delegates: unknown[] } = JSON.parse(found);
  const approvals = parsed.delegates.flatMap((delegate) => {
    const full = parseDelegate({ since: null, ...Object(delegate) });
    return full ? [{ account: full.account, program: full.program }] : [];
  });
  return { wallet, approvals };
}

test("the drained wallet's approvals give the same transaction, or the same refusal", () => {
  const { wallet, approvals } = approvalsIn("approvals");
  const built = (run: typeof revokeTransactions, accounts: typeof approvals) =>
    outcome(() => asHex(run(wallet, accounts, ZERO_HASH)));
  const real = approvals.filter(({ account }) => isAddress(account));

  expect([approvals.length, real.length]).toEqual([10, 9]);
  expect(built(revokeTransactions, approvals)).toEqual(built(old.revokeTransactions, approvals));
  expect(built(revokeTransactions, real)).toEqual(built(old.revokeTransactions, real));
  expect(revokeTransactions(wallet, real, ZERO_HASH)).toHaveLength(1);
});

test("any number of accounts gives byte for byte the old transactions", () => {
  const all = Array.from({ length: 130 }, (_, index) => ({
    account: encode(new Uint8Array(32).fill(index + 1)),
    program: index % 3 ? TOKEN : TOKEN_2022,
  }));
  const counts = [0, 1, 2, 19, 20, 21, 40, 41, 130];
  const built = (run: typeof revokeTransactions) =>
    counts.map((count) => asHex(run(OWNER, all.slice(0, count), CLOCK)));

  expect(PER_TRANSACTION).toBe(old.PER_TRANSACTION);
  expect(built(revokeTransactions)).toEqual(built(old.revokeTransactions));
});

test("every odd owner, account, program and blockhash is taken or refused as before", () => {
  const some = [...ODD_TEXTS, ZERO_HASH];
  const built = (run: typeof revokeMessage) =>
    some.flatMap((odd) => [
      outcome(() => hexOf(run(odd, [{ account: VOTE, program: TOKEN }], ZERO_HASH))),
      outcome(() => hexOf(run(OWNER, [{ account: odd, program: TOKEN }], ZERO_HASH))),
      outcome(() => hexOf(run(OWNER, [{ account: VOTE, program: odd }], ZERO_HASH))),
      outcome(() => hexOf(run(OWNER, [{ account: VOTE, program: TOKEN }], odd))),
    ]);

  expect(built(revokeMessage)).toEqual(built(old.revokeMessage));
});

test("a transaction cut short, lengthened or with any byte changed reads as before", () => {
  const approvals = [
    { account: VOTE, program: TOKEN },
    { account: RENT, program: TOKEN_2022 },
  ];
  const [good = new Uint8Array()] = revokeTransactions(OWNER, approvals, ZERO_HASH);
  const values = [0, 1, 2, 3, 4, 5, 6, 127, 128, 255];
  const altered = [...good.keys()].flatMap((at) =>
    values.map((value) => Uint8Array.from(good, (byte, index) => (index === at ? value : byte))),
  );
  const cut = [...good.keys()].map((length) => good.subarray(0, length));
  const all = [good, Uint8Array.from([...good, 0]), ...altered, ...cut];
  const read = (run: (transaction: Uint8Array) => unknown) =>
    all.map((transaction) => outcome(() => run(transaction)));

  expect(read(readRevokes)).toEqual(read(old.readRevokes));
});

test("the page marks as many characters of an address as the detector compares", () => {
  expect(ENDS).toBe(oldDetect().ENDS);
});
