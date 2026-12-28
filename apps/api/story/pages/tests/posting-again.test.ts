import test from "node:test";
import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { Keypair } from "@solana/web3.js";
import { AppendLog } from "../../../append-log/index.ts";
import { place } from "../../tests/fixtures/world.ts";
import { found } from "../../../../../tests/shared/found.ts";
import { connectionTo, FakeSolana } from "../../tests/fixtures/solana.ts";
import { Pages } from "../posting.ts";
import type { PagesParts } from "../posting.ts";
import { PROGRAM_ID, decodeIx, disc, ix } from "../program.ts";

const START = Date.parse("2026-12-06T00:10:00.000Z");
const TWO_HOURS = 7_200_000;

function posting(t: TestContext, line: string, extra: Partial<PagesParts> = {}) {
  const file = path.join(place(t), "story.jsonl");
  new AppendLog(file, () => START).add({ chain: 1, type: "line", n: 1, who: "ben", line });
  const recorder = Keypair.generate();
  const solana = new FakeSolana(recorder);
  return { solana, recorder, pages: new Pages({ file, connection: connectionTo(solana), recorder, now: () => START + TWO_HOURS, say: () => {}, pause: async () => {}, ...extra }) };
}

test("a transaction Solana has already made final counts as sent", async (t) => {
  let pauses = 0;
  const { solana, pages } = posting(t, "A castle!", { pause: async () => { pauses += 1; if (pauses > 9) throw new Error("still waiting"); } });
  solana.getSignatureStatuses = async () => ({ value: [{ confirmationStatus: "finalized", err: null }] });
  await pages.step();
  assert.deepEqual(solana.sent, ["open_page", "write_text", "close_page"]);
  assert.equal(pauses, 0);
});

test("an open page whose text so far is not the file's is dropped and written again", async (t) => {
  const { solana, pages } = posting(t, "a".repeat(2000));
  const send = solana.sendRawTransaction.bind(solana);
  solana.sendRawTransaction = async (raw) => {
    if (solana.sent.length === 2) throw new Error("the server stopped");
    return send(raw);
  };
  await assert.rejects(pages.step());
  solana.sendRawTransaction = send;
  solana.state.textHash = Buffer.alloc(32, 7);
  await pages.step();
  assert.deepEqual(solana.sent.slice(2, 4), ["abandon_page", "open_page"]);
  assert.equal(found(solana.pages[0]).text.toString(), `L\t1\tben\t${"a".repeat(2000)}\n`);
});

test("a long page gets through however many sends fail, as long as they don't fail in a row", async (t) => {
  const { solana, pages } = posting(t, "a".repeat(6000));
  solana.fail = Array.from({ length: 16 }, (_, i) => (i % 2 ? undefined : "dropped"));
  await pages.step();
  assert.equal(solana.pages.length, 1);
});

test("an instruction that was cut off is not read", () => {
  const lengths = { open_page: 135, write_text: 15, close_page: 7, abandon_page: 7, initialize: 39 };
  for (const [name, length] of Object.entries(lengths)) assert.equal(decodeIx(Buffer.concat([disc(name), Buffer.alloc(length)])), null);
});

test("text that says it is longer than it is, is not read", () => {
  const says = (length: number) => Buffer.concat([disc("write_text"), Buffer.alloc(12), Buffer.from([length, 0, 0, 0]), Buffer.from("abc")]);
  const whole = decodeIx(says(3));
  assert.ok(whole?.name === "write_text");
  assert.equal(whole.bytes.toString(), "abc");
  assert.equal(decodeIx(says(4)), null);
});

test("a transaction Solana says nothing about is given up after two minutes", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: START });
  const waits = async (ms: number) => {
    t.mock.timers.setTime(Date.now() + ms);
    if (Date.now() > START + TWO_HOURS) throw new Error("still waiting");
  };
  const { solana, recorder, pages } = posting(t, "A castle!", { pause: waits });
  solana.sendRawTransaction = async () => "sig1";
  solana.getSignatureStatuses = async () => ({ value: [null] });
  await assert.rejects(pages.send(ix.closePage(PROGRAM_ID, pages.record, recorder.publicKey, 0)), /sig1 wasn't confirmed in 120 seconds/);
});

test("a page Solana took but doesn't show is an error, and not waited for without end", async (t) => {
  let pauses = 0;
  const { solana, pages } = posting(t, "A castle!", { pause: async () => { pauses += 1; if (pauses > 50) throw new Error("still waiting"); } });
  const before = solana.account();
  solana.getAccountInfo = async () => ({ data: before });
  await assert.rejects(pages.step(), /page 0 was sent but the record doesn't show it/);
  assert.equal(solana.pages.length, 1);
});
