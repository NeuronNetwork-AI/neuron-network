import { test } from "node:test";
import assert from "node:assert/strict";
import D from "../../site/checkup/detect.js";
import type { Transaction } from "../../site/checkup/detect.js";
import { made, WALLET, REAL, transfer, transaction, paid, dusted } from "./fake-mainnet.ts";

const MINE = made("MyTa", "a", "1111");
const ALSO_MINE = made("MyTb", "b", "1111");
const balance = (accountIndex: number, owner: string) => ({ accountIndex, owner, mint: "Mint1", uiTokenAmount: { amount: "9", decimals: 6 } });
const transfers = (...txs: Transaction[]) => txs.flatMap((tx) => D.transfersOf(tx, WALLET));

test("a missing, failed or bare transaction moves nothing", () => {
  const failed = paid("s", 1);
  failed.meta.err = { InstructionError: [0, "Custom"] };

  assert.equal(transfers(paid("ok", 1)).length, 1);
  assert.deepEqual([D.transfersOf(null, WALLET), D.transfersOf({ transaction: {} } as Transaction, WALLET), D.transfersOf(failed, WALLET)], [[], [], []]);
});

test("instructions the RPC could not parse are skipped and the ones beside them kept", () => {
  const tx = paid("s", 1);
  tx.transaction.message.instructions.unshift({ programId: "x", data: "3Bxs" }, { program: "spl-memo", parsed: "hello" }, { program: "system", parsed: { type: "transfer" } });

  assert.deepEqual(transfers(tx).map((x) => x.other), [REAL]);
});

test("a transfer made inside another program's instruction is found", () => {
  const tx = paid("s", 1);
  tx.meta.innerInstructions = [{ index: 0, instructions: [transfer(REAL, WALLET, 7)] }];

  assert.deepEqual(transfers(tx).map((x) => [x.dir, x.amount]), [["out", 5000000000n], ["in", 7n]]);
});

test("tokens moved between two of the wallet's own accounts are not a transfer", () => {
  const move = { program: "spl-token", parsed: { type: "transfer", info: { source: MINE, destination: ALSO_MINE, amount: "9" } } };
  const tx = transaction("s", 1, WALLET, [move]);
  tx.meta.preTokenBalances = [balance(1, WALLET), balance(2, WALLET)];

  const unrelated = D.transfersOf(tx, WALLET);
  tx.meta.preTokenBalances = [balance(1, WALLET), balance(2, REAL)];

  assert.deepEqual(unrelated, []);
  assert.deepEqual(D.transfersOf(tx, WALLET).map((x) => [x.dir, x.other, x.asset, x.decimals]), [["out", REAL, "Mint1", 6]]);
});

test("a token transfer with no balances listed uses the signer as sender and an unknown token", () => {
  const move = { program: "spl-token", parsed: { type: "transfer", info: { source: MINE, destination: REAL, authority: WALLET, amount: "3" } } };

  const found = D.transfersOf(transaction("s", 1, WALLET, [move]), WALLET);

  assert.deepEqual(found.map((x) => [x.dir, x.other, x.asset, x.amount, x.decimals]), [["out", REAL, "unknown", 3n, null]]);
});

test("a stablecoin amount with unknown decimals is not called dust", () => {
  const usdc = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";

  assert.equal(D.isDust({ asset: usdc, amount: 1n, decimals: null }), false);
});

test("a wallet with no transfers has nothing real, no fakes, no losses and no strangers", () => {
  const found = D.findPoisoning([]);

  assert.deepEqual([found.real.size, found.attempts, found.losses, found.strangers], [0, [], [], 0]);
});

test("a wallet that has only ever received dust counts strangers and no fakes", () => {
  const found = D.findPoisoning(transfers(dusted("a", 1, REAL), dusted("b", 2, made("Qth3", "x", "1111"))));

  assert.deepEqual([found.attempts.length, found.real.size, found.strangers], [0, 0, 2]);
});

test("an address the wallet paid before it ever sent dust stays real", () => {
  const found = D.findPoisoning(transfers(dusted("d", 20, REAL), paid("p", 10)));

  assert.deepEqual([[...found.real.keys()], found.attempts.length, found.strangers], [[REAL], 0, 0]);
});

test("dust the wallet signed for itself is not an attempt", () => {
  const fake = made("4Kqm", "fake", "Zt7P");
  const signed = transaction("s", 20, WALLET, [transfer(fake, WALLET, 1)]);

  const found = D.findPoisoning(transfers(paid("p", 10), signed));

  assert.deepEqual([found.real.size, found.attempts.length, found.strangers], [1, 0, 0]);
});

test("money moved out without the wallet's signature does not make the receiver real", () => {
  const drainer = made("Dra1", "x", "1111");
  const drained = transaction("s", 10, drainer, [transfer(WALLET, drainer, 5_000_000_000)]);

  const found = D.findPoisoning(transfers(drained, paid("p", 11)));

  assert.deepEqual([...found.real.keys()], [REAL]);
});

test("a fake is matched to the address it shares both ends with over one it shares one end with", () => {
  const oneEnd = made("4Kqm", "other", "1111");
  const fake = made("4Kqm", "fake", "Zt7P");

  const found = D.findPoisoning(transfers(paid("a", 1, oneEnd), paid("b", 2, oneEnd), paid("c", 3), dusted("d", 4, fake)));

  assert.deepEqual(found.attempts.map((a) => [a.imitates, a.ends]), [[REAL, "both"]]);
});

test("of two equally alike addresses, a fake is matched to the one paid more often", () => {
  const rare = made("4Kqm", "rare", "1111");
  const often = made("4Kqm", "often", "2222");

  const found = D.findPoisoning(transfers(paid("a", 1, rare), paid("b", 2, often), paid("c", 3, often), dusted("d", 4, made("4Kqm", "fake", "3333"))));

  assert.deepEqual(found.attempts.map((a) => [a.imitates, a.after]), [[often, 1]]);
});

test("repeated dust from one fake is one attempt, dated from the first", () => {
  const fake = made("4Kqm", "fake", "Zt7P");

  const found = D.findPoisoning(transfers(dusted("late", 30, fake), paid("p", 10), dusted("early", 20, fake)));

  assert.deepEqual(found.attempts.map((a) => [a.times, a.firstAt, a.sig]), [[2, 20, "early"]]);
});
