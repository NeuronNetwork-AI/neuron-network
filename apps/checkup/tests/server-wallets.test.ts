import { test } from "node:test";
import assert from "node:assert/strict";
import D from "../../site/checkup/detect.js";
import type { TestContext } from "node:test";
import type { TokenAccount, Transaction } from "../../site/checkup/detect.js";
import { found } from "../../../tests/shared/found.ts";
import { made, WALLET, delegated, paid, dusted, checkup } from "./fake-mainnet.ts";
import { failsUntilFixed } from "../../../tests/shared/fails-until-fixed.ts";

type Entry = { signature: string; tx: Transaction | null; err?: unknown };

const history = (txs: Transaction[]) => ({ getTransactionsForAddress: () => ({ result: { data: txs } }) });
const payments = (count: number) => Array.from({ length: count }, (_, i) => paid(`p${i}`, 1000 + i));

const oneByOne = (entries: Entry[]) => ({
  getTransactionsForAddress: () => ({ error: { code: -32601, message: "Method not found" } }),
  getSignaturesForAddress: () => ({ result: entries.map((e) => ({ signature: e.signature, err: e.err ?? null })) }),
  getTransaction: ([signature]: [string]) => ({ result: found(entries.find((e) => e.signature === signature)).tx }),
});
const entries = (count: number): Entry[] => Array.from({ length: count }, (_, i) => ({ signature: `p${i}`, tx: paid(`p${i}`, 1000 + i) }));

test("an address with nothing on chain is reported empty, with no history and nothing found", async (t) => {
  const app = await checkup(t);

  const { status, body } = await app.scan();

  const { at, tokens, ...rest } = body;
  assert.equal(status, 200);
  assert.deepEqual(rest, {
    address: WALLET,
    kind: "empty",
    owner: null,
    lamports: "0",
    history: { read: 0, all: true, from: null, to: null },
    fakes: [],
    fakeCount: 0,
    strangers: 0,
    realCount: 0,
    losses: [],
    delegates: [],
    closers: [],
    handovers: [],
  });
});

test("a history one short of 500 transactions is reported as the whole history", async (t) => {
  const app = await checkup(t, history(payments(499)));

  const { body } = await app.scan();

  assert.deepEqual([body.history.read, body.history.all], [499, true]);
});

test("a history that fills all 500 transactions is not reported as the whole history", async (t) => {
  const app = await checkup(t, history(payments(500)));

  const { body } = await app.scan();

  assert.deepEqual([body.history.read, body.history.all], [500, false]);
});

test("approvals across both token programs are all listed, however many there are", async (t) => {
  const byProgram: Record<string, TokenAccount[]> = {
    [D.TOKEN]: Array.from({ length: 101 }, (_, i) => delegated(i, D.TOKEN)),
    [D.TOKEN_2022]: Array.from({ length: 30 }, (_, i) => delegated(200 + i, D.TOKEN_2022)),
  };
  const app = await checkup(t, { getTokenAccountsByOwner: ([, { programId }]) => ({ result: { value: byProgram[programId] } }) });

  const { body } = await app.scan();

  assert.equal(body.delegates.length, 131);
});

test("with more than 60 fakes, 60 are listed, a both-ends one first even when oldest, and all are counted", async (t) => {
  const bothEnds = made("4Kqm", "fake", "Zt7P");
  const oneEnd = Array.from({ length: 60 }, (_, i) => made("4Kqm", `n${i}z`, "1111"));
  const dust = [dusted("both", 2000, bothEnds), ...oneEnd.map((from, i) => dusted(`d${i}`, 3000 + i, from))];
  const app = await checkup(t, history([paid("real", 1000), ...dust]));

  const { body } = await app.scan();

  assert.deepEqual([body.fakeCount, body.fakes.length, body.fakes[0]?.fake], [61, 60, bothEnds]);
});

test("without the history method, every successful transaction past the first batch of eight is read", async (t) => {
  const app = await checkup(t, oneByOne(entries(20)));

  const { body } = await app.scan();

  assert.equal(body.history.read, 20);
});

test("without the history method, failed and missing transactions are left out", async (t) => {
  const list = entries(3);
  found(list[0]).err = { InstructionError: [0, "Custom"] };
  found(list[1]).tx = null;
  const app = await checkup(t, oneByOne(list));

  const { body } = await app.scan();

  assert.deepEqual([body.history.read, body.history.from], [1, 1002]);
});

test("without the history method, 500 signatures with a failed one are not called the whole history", failsUntilFixed("server.ts: history.all counts the transactions kept, not the signatures read", async (t: TestContext) => {
  const list = entries(500);
  found(list[0]).err = { InstructionError: [0, "Custom"] };
  const app = await checkup(t, oneByOne(list));

  const { body } = await app.scan();

  assert.deepEqual([body.history.read, body.history.all], [499, false]);
}));
