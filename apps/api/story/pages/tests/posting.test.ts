import test from "node:test";
import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { Keypair } from "@solana/web3.js";
import { AppendLog } from "../../../append-log/index.ts";
import { place } from "../../tests/fixtures/world.ts";
import { found } from "../../../../../tests/shared/found.ts";
import { connectionTo, FakeSolana } from "../../tests/fixtures/solana.ts";
import { HOUR_MS } from "../cutting.ts";
import { ZERO } from "../hashes.ts";
import { Pages } from "../posting.ts";
import type { PagesParts } from "../posting.ts";
import { ix } from "../program.ts";

const START = Date.parse("2026-12-06T00:10:00.000Z");
const settle = () => new Promise((resolve) => setImmediate(resolve));

const opening = ({ programId, record, recorder }: Pages) => {
  const header = { index: 0, firstEntry: 0, lastEntry: 0, prevRecordHead: ZERO, recordHead: ZERO, firstTurn: 1, lastTurn: 1, lines: 1, chainSlot: 1, fromTs: 1, toTs: 1, textLen: 10 };
  return ix.openPage(programId, record, recorder.publicKey, header);
};

function posting(t: TestContext, extra: Partial<PagesParts> = {}) {
  const file = path.join(place(t), "story.jsonl");
  const record = new AppendLog(file, () => START);
  record.add({ chain: 1, type: "line", n: 1, who: "ben", kind: "speech", question: "What?", line: "A castle!", raw: "A castle!", seed: 1, slots: [1, 2], promptTx: "tx" });
  const recorder = Keypair.generate();
  const solana = new FakeSolana(recorder);
  const pages = new Pages({ file, connection: connectionTo(solana), recorder, now: () => START + 2 * HOUR_MS, say: () => {}, pause: async () => {}, ...extra });
  return { pages, solana };
}

test("a look that is still going on is not joined by the next, and none comes after a stop", async (t) => {
  t.mock.timers.enable({ apis: ["setInterval"] });
  const { pages, solana } = posting(t);
  const waiting: ((why: Error) => void)[] = [];
  solana.getAccountInfo = () => new Promise((_resolve, reject) => waiting.push(reject));
  pages.start(1000);
  t.mock.timers.tick(3000);
  assert.equal(waiting.length, 1);
  found(waiting[0])(new Error("the node went away"));
  await settle();
  t.mock.timers.tick(1000);
  assert.equal(waiting.length, 2);
  found(waiting[1])(new Error("the node went away"));
  await settle();
  pages.stop();
  t.mock.timers.tick(5000);
  assert.equal(waiting.length, 2);
});

test("a transaction whose time ran out is known by the block height, long before the two minutes are over", async (t) => {
  let pauses = 0;
  const pause = async () => {
    pauses += 1;
    if (pauses > 200) throw new Error("still waiting");
  };
  const { pages, solana } = posting(t, { pause });
  solana.unseen = true;
  await assert.rejects(pages.send(opening(pages)), /ran out of time before it was confirmed/);
  assert.equal(pauses, 4);
});

test("another page that opens on the record in between is left alone", async (t) => {
  const { pages, solana } = posting(t);
  const send = solana.sendRawTransaction.bind(solana);
  solana.sendRawTransaction = async (raw) => {
    await send(raw);
    solana.state.page = { ...found(solana.state.page), lines: 99 };
    throw new Error("the answer was lost");
  };
  await assert.rejects(pages.step(), /^Error: another page is open on the record \(page 0\); leaving it alone$/);
  assert.deepEqual(solana.sent, ["open_page"]);
});
